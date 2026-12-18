// herramientas.ts — las 10 herramientas MCP del sistema (port de
// internal/mcpserver/herramientas*.go). Las herramientas de control de
// servidores del monolito no sobreviven en serverless: estado_sistema lo
// indica con una nota. Todas pasan por la matriz de permisos del nucleo con
// el usuario sintético del agente (rol AGENTE_IA por defecto).

import {
  ACCION_ADICION, ACCION_EDICION, ACCION_ELIMINACION, etiqueta,
  type BD, type Opc, type Rec, type Servicio,
} from "@seguridad-social/nucleo";

export interface DeposMcp {
  svc: Servicio;
  bd: BD;
  rolAgente: string;
  usuarioAgente: string;
  version: string;
  /** token compartido de los agentes (Authorization: Bearer) */
  mcpToken: string;
}

export interface HerramientaDef {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
}

export type ResultadoH = { ok: true; datos: unknown } | { ok: false; error: string };

export type Herramienta = HerramientaDef & {
  ejecutar(d: DeposMcp, opc: Opc, args: Rec): Promise<ResultadoH>;
};

// ── Lectura/validación de argumentos (herramientas_args.go) ─────────────────

function argModelo(d: DeposMcp, args: Rec): { valor?: string; error?: string } {
  const mod = args["modelo"];
  if (typeof mod !== "string" || mod === "") {
    return { error: "falta el argumento «modelo» (clave del modelo, ej. prestaciones)" };
  }
  try {
    d.svc.modelo(mod);
  } catch {
    return { error: `modelo desconocido «${mod}»; use listar_modelos para ver las claves válidas` };
  }
  return { valor: mod };
}

function argID(args: Rec): { valor?: number; error?: string } {
  const raw = args["id"];
  if (raw === undefined || raw === null) return { error: "falta el argumento «id»" };
  if (typeof raw === "number" && Number.isFinite(raw)) return { valor: Math.trunc(raw) };
  if (typeof raw === "string") {
    const n = Number(raw.trim());
    if (Number.isFinite(n) && raw.trim() !== "") return { valor: Math.trunc(n) };
  }
  return { error: "«id» debe ser un número entero" };
}

function argDatos(args: Rec): { valor?: Rec; error?: string } {
  const raw = args["datos"];
  if (raw === undefined || raw === null) {
    return { error: "falta el argumento «datos» con los campos del registro" };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "«datos» debe ser un objeto {campo: valor}" };
  }
  return { valor: raw as Rec };
}

function argFiltros(args: Rec): Record<string, string> {
  const filtros: Record<string, string> = {};
  const raw = args["filtros"];
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Rec)) {
      if (typeof v === "string") filtros[k] = v;
      else if (typeof v === "number") filtros[k] = Number.isInteger(v) ? String(Math.trunc(v)) : String(v);
      else if (typeof v === "boolean") filtros[k] = v ? "true" : "false";
      else filtros[k] = String(v);
    }
  }
  return filtros;
}

function limitar(v: unknown, def: number, max: number): number {
  const n = typeof v === "number" ? Math.trunc(v) : 0;
  if (n <= 0) return def;
  return n > max ? max : n;
}

/** Normaliza un record para salida JSON (sin secretos). */
function convertirRecord(rec: Rec): Rec {
  const out: Rec = {};
  for (const [k, v] of Object.entries(rec)) {
    out[k] = k === "password" ? "(oculto)" : v;
  }
  return out;
}

/** Normaliza «accion» (nombre o action_flag de Django) a «1»/«2»/«3». */
function accionFlag(s: string): string {
  const t = s.trim().toUpperCase();
  if (["ADICION", "1", "ADDED"].includes(t)) return ACCION_ADICION;
  if (["MODIFICACION", "MODIFICACIÓN", "2", "CHANGED"].includes(t)) return ACCION_EDICION;
  if (["ELIMINACION", "ELIMINACIÓN", "3", "DELETED"].includes(t)) return ACCION_ELIMINACION;
  return s;
}

/** Usuario sintético del agente: el rol configurado actúa sobre la matriz de
 * permisos de la tabla permisos (service.permisoPara). */
function usuarioAgente(d: DeposMcp): Rec {
  return { rol: d.rolAgente, username: d.usuarioAgente, is_active: true };
}

async function permisoDe(d: DeposMcp, key: string) {
  return d.svc.permisoPara(usuarioAgente(d), key);
}

function esquema(properties: Record<string, unknown>, required?: string[]): HerramientaDef["inputSchema"] {
  return { type: "object", properties, ...(required ? { required } : {}) };
}

const S_MODELO = { type: "string", description: "clave del modelo (ej. prestaciones)" };
const S_ID = { type: "number", description: "identificador del registro" };
const S_DATOS = { type: "object", additionalProperties: true, description: "campos del registro {campo: valor}" };

// ── Las 10 herramientas ─────────────────────────────────────────────────────

export const HERRAMIENTAS: Herramienta[] = [
  {
    name: "listar_modelos",
    description: "Lista los modelos del sistema (app, clave, nombre, tabla y nº de registros) filtrados por los permisos del agente. Úsala primero para descubrir las claves válidas.",
    inputSchema: esquema({}),
    async ejecutar(d) {
      const out: Rec[] = [];
      for (const mod of d.svc.registry().all()) {
        if (!mod.menu) continue;
        const perm = await permisoDe(d, mod.key);
        if (!perm.ver) continue;
        const total = await d.svc.contar(mod.key);
        out.push({
          modelo: mod.key, app: mod.app, nombre: mod.name,
          plural: mod.namePlural, tabla: mod.table, total, campos: mod.fields.length,
        });
      }
      return { ok: true, datos: { total_modelos: out.length, modelos: out } };
    },
  },
  {
    name: "esquema_modelo",
    description: "Devuelve el esquema completo de un modelo: campos, tipos, obligatorios, opciones choice, FK y valores por defecto. Consúltalo antes de crear o actualizar.",
    inputSchema: esquema({ modelo: S_MODELO }, ["modelo"]),
    async ejecutar(d, _opc, args) {
      const key = argModelo(d, args);
      if (key.error) return { ok: false, error: key.error };
      if (!(await permisoDe(d, key.valor!)).ver) {
        return { ok: false, error: `su rol «${d.rolAgente}» no tiene permiso de lectura sobre «${key.valor}»` };
      }
      const mod = d.svc.modelo(key.valor!);
      const campos = mod.fields.map((f) => {
        const c: Rec = { campo: f.name, etiqueta: f.label, tipo: f.type, obligatorio: f.required };
        if (f.maxLen && f.maxLen > 0) c["max_longitud"] = f.maxLen;
        if (f.default) c["por_defecto"] = f.default;
        if (f.fkModel) {
          c["fk_a"] = f.fkModel;
          c["al_eliminar"] = f.onDelete || "PROTECT";
        }
        if (f.help) c["ayuda"] = f.help;
        if (f.readOnly || f.autoNow) c["solo_lectura"] = true;
        if (f.choices.length > 0) {
          c["opciones"] = f.choices.map((ch) => ({ valor: ch.value, etiqueta: ch.label }));
        }
        if (f.min !== undefined) c["min"] = f.min;
        if (f.max !== undefined) c["max"] = f.max;
        return c;
      });
      return {
        ok: true,
        datos: {
          modelo: mod.key, app: mod.app, nombre: mod.name,
          plural: mod.namePlural, orden: mod.orderBy,
          buscables: mod.searchFields, campos,
        },
      };
    },
  },
  {
    name: "listar_registros",
    description: "Lista registros de un modelo con búsqueda textual, filtros exactos y paginación.",
    inputSchema: esquema({
      modelo: S_MODELO,
      busqueda: { type: "string", description: "texto libre sobre los campos buscables del modelo" },
      filtros: { type: "object", additionalProperties: true, description: "filtros exactos {campo: valor}; FK y choice por valor; texto con LIKE" },
      pagina: { type: "number", description: "página (1-based, por defecto 1)" },
      tamano_pagina: { type: "number", description: "registros por página (por defecto 50, máx. 200)" },
    }, ["modelo"]),
    async ejecutar(d, _opc, args) {
      const key = argModelo(d, args);
      if (key.error) return { ok: false, error: key.error };
      if (!(await permisoDe(d, key.valor!)).ver) {
        return { ok: false, error: `su rol «${d.rolAgente}» no tiene permiso de lectura sobre «${key.valor}»` };
      }
      const opts = {
        search: typeof args["busqueda"] === "string" ? args["busqueda"] : "",
        filters: argFiltros(args),
        page: limitar(args["pagina"], 1, 100000),
        pageSize: limitar(args["tamano_pagina"], 50, 200),
      };
      const { filas, total } = await d.svc.listar(key.valor!, opts);
      return {
        ok: true,
        datos: {
          modelo: key.valor, total,
          pagina: opts.page, por_pagina: opts.pageSize,
          resultados: filas.map(convertirRecord),
        },
      };
    },
  },
  {
    name: "obtener_registro",
    description: "Obtiene un registro por su id con las etiquetas de sus FK resueltas.",
    inputSchema: esquema({ modelo: S_MODELO, id: S_ID }, ["modelo", "id"]),
    async ejecutar(d, _opc, args) {
      const key = argModelo(d, args);
      if (key.error) return { ok: false, error: key.error };
      const id = argID(args);
      if (id.error) return { ok: false, error: id.error };
      if (!(await permisoDe(d, key.valor!)).ver) {
        return { ok: false, error: `su rol «${d.rolAgente}» no tiene permiso de lectura sobre «${key.valor}»` };
      }
      const rec = await d.svc.obtener(key.valor!, id.valor!);
      if (!rec) return { ok: false, error: `registro #${id.valor} de «${key.valor}» no existe` };
      return { ok: true, datos: convertirRecord(rec) };
    },
  },
  {
    name: "crear_registro",
    description: "Crea un registro. Consulta esquema_modelo primero. La operación queda en el historial de cambios (LogEntry) con el actor del agente.",
    inputSchema: esquema({ modelo: S_MODELO, datos: S_DATOS }, ["modelo", "datos"]),
    async ejecutar(d, opc, args) {
      const key = argModelo(d, args);
      if (key.error) return { ok: false, error: key.error };
      if (!(await permisoDe(d, key.valor!)).crear) {
        return { ok: false, error: `su rol «${d.rolAgente}» no tiene permiso de creación sobre «${key.valor}»` };
      }
      const datos = argDatos(args);
      if (datos.error) return { ok: false, error: datos.error };
      delete (datos.valor as Rec)["id"];
      const { id, errores } = await d.svc.crear(opc, key.valor!, datos.valor!);
      if (errores.length > 0) {
        return { ok: false, error: `validación falló (${errores.length}): ${errores.join(" | ")}` };
      }
      const rec = await d.svc.obtener(key.valor!, id!);
      return { ok: true, datos: { creado: true, modelo: key.valor, id, registro: rec ? convertirRecord(rec) : null } };
    },
  },
  {
    name: "actualizar_registro",
    description: "Actualiza un registro como parche parcial: solo cambian los campos presentes en «datos». Queda en el historial con el detalle de campos cambiados.",
    inputSchema: esquema({ modelo: S_MODELO, id: S_ID, datos: S_DATOS }, ["modelo", "id", "datos"]),
    async ejecutar(d, opc, args) {
      const key = argModelo(d, args);
      if (key.error) return { ok: false, error: key.error };
      if (!(await permisoDe(d, key.valor!)).editar) {
        return { ok: false, error: `su rol «${d.rolAgente}» no tiene permiso de modificación sobre «${key.valor}»` };
      }
      const id = argID(args);
      if (id.error) return { ok: false, error: id.error };
      const datos = argDatos(args);
      if (datos.error) return { ok: false, error: datos.error };
      delete (datos.valor as Rec)["id"];
      const { errores } = await d.svc.actualizar(opc, key.valor!, id.valor!, datos.valor!);
      if (errores.length > 0) {
        return { ok: false, error: `validación falló (${errores.length}): ${errores.join(" | ")}` };
      }
      const rec = await d.svc.obtener(key.valor!, id.valor!);
      return { ok: true, datos: { actualizado: true, modelo: key.valor, id: id.valor, registro: rec ? convertirRecord(rec) : null } };
    },
  },
  {
    name: "eliminar_registro",
    description: "Elimina un registro resolviendo dependencias como Django (PROTECT/CASCADE/SET_NULL). Pide confirmación al usuario antes de llamarla.",
    inputSchema: esquema({ modelo: S_MODELO, id: S_ID }, ["modelo", "id"]),
    async ejecutar(d, opc, args) {
      const key = argModelo(d, args);
      if (key.error) return { ok: false, error: key.error };
      if (!(await permisoDe(d, key.valor!)).eliminar) {
        return { ok: false, error: `su rol «${d.rolAgente}» no tiene permiso de eliminación sobre «${key.valor}»` };
      }
      const id = argID(args);
      if (id.error) return { ok: false, error: id.error };
      const old = await d.svc.eliminar(opc, key.valor!, id.valor!);
      return {
        ok: true,
        datos: { eliminado: true, modelo: key.valor, id: id.valor, objeto: etiqueta(old, d.svc.modelo(key.valor!)) },
      };
    },
  },
  {
    name: "historial_reciente",
    description: "Historial de cambios global estilo Django LogEntry: últimas operaciones con usuario, objeto, acción (1 añadido, 2 modificado, 3 eliminado) y campos cambiados.",
    inputSchema: esquema({
      usuario: { type: "string", description: "filtrar por nombre de usuario" },
      modelo: { type: "string", description: "filtrar por clave de modelo" },
      accion: { type: "string", description: "ADICION | MODIFICACION | ELIMINACION (o action_flag 1/2/3)" },
      limite: { type: "number", description: "nº de entradas (por defecto 100, máx. 200)" },
    }),
    async ejecutar(d, _opc, args) {
      if (!(await permisoDe(d, "logentries")).ver) {
        return { ok: false, error: `su rol «${d.rolAgente}» no tiene permiso de lectura sobre el historial` };
      }
      const filtros: Record<string, string> = {};
      if (typeof args["usuario"] === "string" && args["usuario"] !== "") filtros["usuario_nombre"] = args["usuario"];
      if (typeof args["modelo"] === "string" && args["modelo"] !== "") filtros["modelo"] = args["modelo"];
      if (typeof args["accion"] === "string" && args["accion"] !== "") filtros["accion"] = accionFlag(args["accion"]);
      const { filas, total } = await d.svc.listar("logentries", {
        filters: filtros, page: 1, pageSize: limitar(args["limite"], 100, 200),
      });
      return { ok: true, datos: { total, entradas: entradasLog(filas) } };
    },
  },
  {
    name: "historial_objeto",
    description: "Historial completo de un objeto concreto (equivalente a «History» del admin de Django).",
    inputSchema: esquema({ modelo: S_MODELO, id: S_ID }, ["modelo", "id"]),
    async ejecutar(d, _opc, args) {
      const key = argModelo(d, args);
      if (key.error) return { ok: false, error: key.error };
      const id = argID(args);
      if (id.error) return { ok: false, error: id.error };
      const perm = await permisoDe(d, key.valor!);
      if (!perm.ver || !(await permisoDe(d, "logentries")).ver) {
        return { ok: false, error: `su rol «${d.rolAgente}» no tiene permiso para ver este historial` };
      }
      const { filas, total } = await d.svc.listar("logentries", {
        filters: { modelo: key.valor!, objeto_id: String(id.valor) },
        pageSize: 200,
      });
      return { ok: true, datos: { modelo: key.valor, id: id.valor, total, entradas: entradasLog(filas) } };
    },
  },
  {
    name: "estado_sistema",
    description: "Estado del sistema: motor de base de datos, versión y timestamp.",
    inputSchema: esquema({}),
    async ejecutar(d) {
      const ping = await d.bd.ejecutar("SELECT 1 AS ok");
      return {
        ok: true,
        datos: {
          version: d.version,
          motor_bd: d.bd.motor,
          dialecto: "sqlite",
          ping_bd: ping.filas.length === 1,
          timestamp: new Date().toISOString(),
          servidores: [],
          nota: "modo serverless: los servicios (api, web, panel) se despliegan por separado en Vercel; no hay servidores gestionados por este proceso",
        },
      };
    },
  },
];

/** Convierte LogEntry records a salida compacta. */
function entradasLog(recs: Rec[]): Rec[] {
  return recs.map((r) => ({
    fecha: r["creado_en"],
    usuario: r["usuario_nombre"],
    modelo: r["modelo"],
    objeto_id: r["objeto_id"],
    objeto: r["objeto_repr"],
    accion: r["accion"],
    mensaje: r["mensaje"],
  }));
}
