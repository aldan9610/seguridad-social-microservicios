// datos.ts — construcción de los datos de cada vista (port de
// datos_dashboard.go, datos_listado.go y datos_mapa.go).

import { campo, camposLista, etiquetaOpcion, nombreHumano, APP_TITLES } from "$nucleo";
import type { Field, Model, Rec } from "$nucleo";
import type { ServicioNucleo } from "$nucleo";

function fmt(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

// ── Dashboard (datos_dashboard.go) ──────────────────────────────────────────

export interface KPI {
  etiqueta: string;
  valor: number;
  icono: string;
  clave: string;
}

export interface PrestacionTipo {
  tipo: string;
  cantidad: number;
  total: number;
}

export interface DatoDashboard {
  kpis: KPI[];
  porTipo: PrestacionTipo[];
  abiertas: { titulo: string; prioridad: string; prioridadLabel: string }[];
  stockBajo: { nombre: string; cantidad: number; minimo: number }[];
  pendientes: { titulo: string; fecha: string; tipo: string }[];
}

export async function datosDashboard(svc: ServicioNucleo): Promise<DatoDashboard> {
  const kpi = async (key: string): Promise<number> => svc.contar(key);

  // prestaciones agrupadas por tipo
  const porTipo: PrestacionTipo[] = [];
  const { filas: prest } = await svc.listar("prestaciones", { pageSize: 5000 });
  {
    const totales = new Map<string, number>();
    const conteos = new Map<string, number>();
    for (const r of prest) {
      const tipo = fmt(r["tipo"]) || "OTRO";
      conteos.set(tipo, (conteos.get(tipo) ?? 0) + 1);
      const v = r["total"];
      if (typeof v === "number") totales.set(tipo, (totales.get(tipo) ?? 0) + v);
    }
    const orden = ["PENSION", "SUBSIDIO", "COMBINADA", "OTRO"];
    const labels = new Map<string, string>();
    const f = campo(svc.modelo("prestaciones"), "tipo");
    if (f) for (const ch of f.choices) labels.set(ch.value, ch.label);
    for (const t of orden) {
      const n = conteos.get(t) ?? 0;
      if (n === 0) continue;
      porTipo.push({ tipo: labels.get(t) ?? t, cantidad: n, total: totales.get(t) ?? 0 });
    }
  }

  // situaciones SAF abiertas por prioridad
  const { filas: sit } = await svc.listar("situaciones_saf", {
    filters: { estado: "ABIERTA" },
    pageSize: 100,
  });
  const fPrioridad = campo(svc.modelo("situaciones_saf"), "prioridad");
  const abiertas = sit.map((r) => ({
    titulo: fmt(r["titulo"]),
    prioridad: fmt(r["prioridad"]),
    prioridadLabel: fPrioridad ? etiquetaOpcion(fPrioridad, fmt(r["prioridad"])) : fmt(r["prioridad"]),
  }));

  // items con stock bajo
  const { filas: items } = await svc.listar("items_inventario", { pageSize: 500 });
  const stockBajo = items
    .filter((r) => Number(r["cantidad"]) <= Number(r["stock_minimo"]))
    .map((r) => ({
      nombre: fmt(r["nombre"]),
      cantidad: Number(r["cantidad"]),
      minimo: Number(r["stock_minimo"]),
    }));

  // eventos de agenda pendientes
  const { filas: agenda } = await svc.listar("eventos_agenda", {
    filters: { estado: "PENDIENTE" },
    pageSize: 20,
  });
  const fTipoAg = campo(svc.modelo("eventos_agenda"), "tipo");
  const pendientes = agenda.map((r) => ({
    titulo: fmt(r["titulo"]),
    fecha: fmt(r["fecha"]),
    tipo: fTipoAg ? etiquetaOpcion(fTipoAg, fmt(r["tipo"])) : fmt(r["tipo"]),
  }));

  return {
    kpis: [
      { etiqueta: "Prestaciones activas", valor: await kpi("prestaciones"), icono: "💰", clave: "prestaciones" },
      { etiqueta: "Atendidos SAF", valor: await kpi("atendidos_saf"), icono: "🧑‍🦳", clave: "atendidos_saf" },
      { etiqueta: "Módulos asignados", valor: await kpi("asignaciones_modulo"), icono: "📦", clave: "asignaciones_modulo" },
      { etiqueta: "Eventos de agenda", valor: await kpi("eventos_agenda"), icono: "📅", clave: "eventos_agenda" },
      { etiqueta: "Artículos de inventario", valor: await kpi("items_inventario"), icono: "🩺", clave: "items_inventario" },
      { etiqueta: "Situaciones en bitácora", valor: await kpi("situaciones_saf"), icono: "📋", clave: "situaciones_saf" },
    ],
    porTipo,
    abiertas,
    stockBajo,
    pendientes,
  };
}

// ── Listado genérico (datos_listado.go) ─────────────────────────────────────

export interface Columna {
  titulo: string;
  campo: string;
  activa: boolean;
  desc: boolean;
}

export interface Celda {
  esBool: boolean;
  bool?: boolean;
  valor: string;
}

export interface FilaLista {
  id: number;
  celdas: Celda[];
}

export interface FiltroUI {
  campo: string;
  etiqueta: string;
  esBool: boolean;
  opciones?: { value: string; label: string }[];
}

export interface DatosLista {
  modelo: { key: string; nombre: string; plural: string; icono: string };
  q: string;
  total: number;
  pagina: number;
  paginas: number[];
  columnas: Columna[];
  filas: FilaLista[];
  filtros: FiltroUI[];
  filtrosActivos: Record<string, string>;
}

function textoVisible(f: Field, v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (f.type === "choice") return etiquetaOpcion(f, String(v));
  return String(v);
}

/** Traduce querystring a ListOpts con filtros por tipo de campo. */
export function optsDeURL(svc: ServicioNucleo, mod: Model, url: URL) {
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
  void svc;
  return opts;
}

export async function datosListado(
  svc: ServicioNucleo,
  mod: Model,
  url: URL,
): Promise<DatosLista> {
  const opts = optsDeURL(svc, mod, url);
  const { filas, total } = await svc.listar(mod.key, opts);
  const defs = camposLista(mod);
  const ordActual = url.searchParams.get("order") ?? "";

  const columnas: Columna[] = defs.map((f) => ({
    titulo: f.label,
    campo: f.name,
    activa: ordActual === f.name || ordActual === `-${f.name}`,
    desc: ordActual === `-${f.name}`,
  }));

  const filasLista: FilaLista[] = filas.map((rec) => ({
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

  // filtros choice/bool para la barra lateral
  const filtros: FiltroUI[] = [];
  for (const f of mod.fields) {
    if (f.type === "choice") {
      filtros.push({ campo: f.name, etiqueta: f.label, esBool: false, opciones: [...f.choices] });
    } else if (f.type === "bool") {
      filtros.push({ campo: f.name, etiqueta: f.label, esBool: true });
    }
  }

  const size = 25;
  const nPag = Math.max(1, Math.ceil(total / size));
  const paginas: number[] = [];
  for (let i = 1; i <= Math.min(nPag, 12); i++) paginas.push(i);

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
  };
}

// ── Detalle ─────────────────────────────────────────────────────────────────

export interface CampoDetalle {
  nombre: string;
  etiqueta: string;
  tipo: string;
  valor: string;
  esBool: boolean;
  bool?: boolean;
}

export async function datosDetalle(
  svc: ServicioNucleo,
  mod: Model,
  id: number,
): Promise<CampoDetalle[] | null> {
  const rec = await svc.obtener(mod.key, id);
  if (!rec) return null;
  return mod.fields.map((f) => {
    const v = rec[f.name];
    if (f.type === "bool") {
      return { nombre: f.name, etiqueta: f.label, tipo: f.type, valor: "", esBool: true, bool: v === true };
    }
    if (f.type === "fk") {
      const l = rec[`${f.name}_label`];
      return {
        nombre: f.name, etiqueta: f.label, tipo: f.type, esBool: false,
        valor: typeof l === "string" && l !== "" ? l : v === null ? "—" : `#${v}`,
      };
    }
    return { nombre: f.name, etiqueta: f.label, tipo: f.type, valor: textoVisible(f, v), esBool: false };
  });
}

// ── Mapa (datos_mapa.go) ────────────────────────────────────────────────────

export interface PuntoMapa {
  nombre: string;
  consejo: string;
  lat: number | null;
  lon: number | null;
  prioridad: string;
  color: string;
}

export async function datosMapa(svc: ServicioNucleo): Promise<{ puntos: PuntoMapa[]; total: number }> {
  const { filas } = await svc.listar("ubicaciones_asistenciado", { pageSize: 2000 });
  const mod = svc.modelo("ubicaciones_asistenciado");
  const colores: Record<string, string> = {
    "1": "#e11d48", // alta: rojo
    "2": "#f59e0b", // media: ámbar
    "3": "#10b981", // baja: verde
  };
  const puntos: PuntoMapa[] = filas.map((r) => ({
    nombre: fmt(r["nombre_vivienda"]),
    consejo: fmt(r["consejo_popular_label"]),
    lat: typeof r["latitud"] === "number" ? (r["latitud"] as number) : null,
    lon: typeof r["longitud"] === "number" ? (r["longitud"] as number) : null,
    prioridad: fmt(r["prioridad"]),
    color: colores[fmt(r["prioridad"])] ?? "#10b981",
  }));
  void mod;
  return { puntos, total: puntos.length };
}

// ── Menú agrupado por app (para el layout) ──────────────────────────────────

export interface GrupoMenu {
  app: string;
  titulo: string;
  modelos: { key: string; icono: string; plural: string }[];
}

export function menuPublico(svc: ServicioNucleo): GrupoMenu[] {
  const grupos = new Map<string, GrupoMenu>();
  for (const m of svc.registry().menuModelsPublico()) {
    const g = grupos.get(m.app);
    const item = { key: m.key, icono: m.icono, plural: m.namePlural };
    if (g) g.modelos.push(item);
    else grupos.set(m.app, { app: m.app, titulo: APP_TITLES[m.app] ?? nombreHumano(m.app), modelos: [item] });
  }
  return [...grupos.values()];
}

export function usuarioNombre(u: Rec | null): string {
  if (!u) return "";
  const a = typeof u["first_name"] === "string" ? u["first_name"] : "";
  const b = typeof u["last_name"] === "string" ? u["last_name"] : "";
  if (a !== "" && b !== "") return `${a} ${b}`;
  return a !== "" ? a : b || (typeof u["username"] === "string" ? u["username"] : "");
}
