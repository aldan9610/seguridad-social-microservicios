// datos.ts — changelist con filtros/orden/paginación, formularios genéricos
// generados desde los metadatos e historial por objeto (port de
// adminpanel: listas, formularios, historial).

import {
  APP_TITLES, camposEditables, etiquetaOpcion, nombreHumano,
  type Field, type Model, type Rec,
} from "$nucleo";
import type { Servicio } from "$nucleo";

function fmt(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

// ── Índice del panel (Django admin home) ────────────────────────────────────

export interface ModeloIndice {
  key: string;
  icono: string;
  nombre: string;
  plural: string;
  total: number;
  agregar: boolean;
  soloLectura: boolean;
}

export interface GrupoIndice {
  app: string;
  titulo: string;
  modelos: ModeloIndice[];
}

export async function indicePanel(svc: Servicio, u: Rec): Promise<GrupoIndice[]> {
  const matriz = await svc.matrizPermisos(u);
  const grupos = new Map<string, GrupoIndice>();
  for (const m of svc.registry().all()) {
    const perm = matriz[m.key];
    if (!perm?.ver) continue;
    const total = await svc.contar(m.key);
    const item: ModeloIndice = {
      key: m.key,
      icono: m.icono,
      nombre: m.name,
      plural: m.namePlural,
      total,
      agregar: !m.soloLectura && perm.crear,
      soloLectura: m.soloLectura,
    };
    const g = grupos.get(m.app);
    if (g) g.modelos.push(item);
    else grupos.set(m.app, { app: m.app, titulo: APP_TITLES[m.app] ?? nombreHumano(m.app), modelos: [item] });
  }
  return [...grupos.values()];
}

// ── Changelist (listas.go) ──────────────────────────────────────────────────

export interface ColumnaLista {
  titulo: string;
  campo: string;
  activa: boolean;
  desc: boolean;
}

export interface CeldaLista {
  esBool: boolean;
  bool?: boolean;
  valor: string;
}

export interface FilaChangelist {
  id: number;
  celdas: CeldaLista[];
}

export interface DatosChangelist {
  modelo: { key: string; nombre: string; plural: string; icono: string };
  q: string;
  total: number;
  pagina: number;
  paginas: number[];
  columnas: ColumnaLista[];
  filas: FilaChangelist[];
  filtros: { campo: string; etiqueta: string; esBool: boolean; opciones?: { value: string; label: string }[] }[];
  filtrosActivos: Record<string, string>;
  puedeAgregar: boolean;
  puedeEliminar: boolean;
}

function textoVisible(f: Field, v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (f.type === "choice") return etiquetaOpcion(f, String(v));
  return String(v);
}

export async function changelist(
  svc: Servicio,
  mod: Model,
  url: URL,
  perm: { ver: boolean; crear: boolean; eliminar: boolean },
): Promise<DatosChangelist> {
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
  const opts = {
    search: url.searchParams.get("q") ?? "",
    page,
    pageSize: 25,
    order: undefined as string[] | undefined,
    filters: {} as Record<string, string>,
  };
  const ord = url.searchParams.get("order");
  if (ord) opts.order = [ord];
  for (const f of mod.fields) {
    const raw = url.searchParams.get(f.name);
    if (!raw) continue;
    if (["choice", "bool", "fk", "int", "date"].includes(f.type)) {
      opts.filters[f.name] = raw;
    }
  }
  const { filas, total } = await svc.listar(mod.key, opts);
  const defs = mod.fields.filter((f) => f.list);
  const ordActual = url.searchParams.get("order") ?? "";

  const columnas: ColumnaLista[] = defs.map((f) => ({
    titulo: f.label,
    campo: f.name,
    activa: ordActual === f.name || ordActual === `-${f.name}`,
    desc: ordActual === `-${f.name}`,
  }));
  const filasLista: FilaChangelist[] = filas.map((rec) => ({
    id: Number(rec["id"]),
    celdas: defs.map((f) => {
      const v = rec[f.name];
      if (f.type === "bool") return { esBool: true, bool: v === true, valor: "" };
      if (f.type === "fk") {
        const l = rec[`${f.name}_label`];
        return { esBool: false, valor: typeof l === "string" && l !== "" ? l : "—" };
      }
      return { esBool: false, valor: textoVisible(f, v) };
    }),
  }));

  const filtros: DatosChangelist["filtros"] = [];
  for (const f of mod.fields) {
    if (f.type === "choice") {
      filtros.push({ campo: f.name, etiqueta: f.label, esBool: false, opciones: [...f.choices] });
    } else if (f.type === "bool") {
      filtros.push({ campo: f.name, etiqueta: f.label, esBool: true });
    }
  }

  const nPag = Math.max(1, Math.ceil(total / 25));
  const paginas: number[] = [];
  for (let i = 1; i <= Math.min(nPag, 15); i++) paginas.push(i);

  const filtrosActivos: Record<string, string> = {};
  for (const [k, v] of url.searchParams.entries()) {
    if (["q", "page", "order"].includes(k)) continue;
    filtrosActivos[k] = v;
  }

  return {
    modelo: { key: mod.key, nombre: mod.name, plural: mod.namePlural, icono: mod.icono },
    q: opts.search,
    total,
    pagina: opts.page,
    paginas,
    columnas,
    filas: filasLista,
    filtros,
    filtrosActivos,
    puedeAgregar: !mod.soloLectura && perm.crear,
    puedeEliminar: !mod.soloLectura && perm.eliminar,
  };
}

// ── Formularios (formularios.go) ────────────────────────────────────────────

export interface CampoForm {
  nombre: string;
  etiqueta: string;
  tipo: "text" | "password" | "email" | "textarea" | "number" | "int" | "dec" | "bool" | "date" | "time" | "choice" | "fk";
  valor: string;
  bool?: boolean;
  requerido: boolean;
  ayuda: string;
  maxLen?: number;
  opciones?: { value: string; label: string }[];
}

/** Construye la definición de formulario desde los metadatos con los valores
 * actuales (registro existente o valores enviados con errores). */
export async function formularioDe(
  svc: Servicio,
  mod: Model,
  rec: Rec | null,
  enviados: Rec | null,
): Promise<CampoForm[]> {
  const campos: CampoForm[] = [];
  for (const f of camposEditables(mod)) {
    const valorEnviado = enviados && f.name in enviados;
    const valor = valorEnviado ? (enviados[f.name] === null || enviados[f.name] === undefined ? "" : String(enviados[f.name])) : rec && rec[f.name] !== null && rec[f.name] !== undefined ? String(rec[f.name]) : "";
    const base: CampoForm = {
      nombre: f.name,
      etiqueta: f.label,
      tipo: f.type as CampoForm["tipo"],
      valor,
      requerido: f.required,
      ayuda: f.help ?? "",
      maxLen: f.maxLen,
    };
    if (f.type === "bool") base.bool = rec ? rec[f.name] === true : (f.default === "true");
    if (valorEnviado && f.type === "bool") base.bool = enviados[f.name] === "on" || enviados[f.name] === "true";
    if (f.type === "choice") {
      base.opciones = [...f.choices];
    }
    if (f.type === "fk" && f.fkModel) {
      const target = svc.modelo(f.fkModel);
      const { filas } = await svc.listar(f.fkModel, { pageSize: 1000 });
      base.opciones = filas.map((r) => ({
        value: String(r["id"]),
        label: etiquetaFk(r, target),
      }));
    }
    campos.push(base);
  }
  return campos;
}

function etiquetaFk(r: Rec, target: Model): string {
  const label = target.labelFields
    .map((lf) => fmt(r[lf]))
    .filter((s) => s !== "")
    .join(" · ");
  return label !== "" ? label : `#${r["id"]}`;
}

/** Historial de un objeto (LogEntry filtrado). */
export async function historialObjeto(svc: Servicio, key: string, id: number): Promise<Rec[]> {
  const { filas } = await svc.listar("logentries", {
    filters: { modelo: key, objeto_id: String(id) },
    pageSize: 50,
  });
  return filas;
}
