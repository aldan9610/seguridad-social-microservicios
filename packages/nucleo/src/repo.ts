// repo.ts — repositorio genérico CRUD sobre MikroORM (EntityManager +
// QueryBuilder tipado). Port de internal/repo del monolito Go: un único
// motor de consultas para los 23 modelos, ahora con el ORM como capa de
// persistencia (entidades generadas dinámicamente desde los metadatos).

import type { EntityName, SqlEntityManager } from "@mikro-orm/libsql";
import type { Rec } from "./bd.js";
import { accionBorrado, type Field, type Model } from "./tipos.js";

// ── Opciones de listado (opts.go) ───────────────────────────────────────────

export interface ListOpts {
  /** búsqueda textual en searchFields */
  search?: string;
  /** campo → valor exacto (FK, choice, bool, int); los text van con LIKE */
  filters?: Record<string, string>;
  /** campo → igualdad exacta incluso para texto */
  exact?: Record<string, string>;
  /** columnas con prefijo - para descendente */
  order?: string[];
  /** 1-based */
  page?: number;
  /** 0 = 50 */
  pageSize?: number;
  /** sincronización incremental: filas con actualizado_en >= valor (ISO) */
  actualizadoDesde?: string | null;
  /** incluye campos writeOnly (hash bcrypt); solo lo usa la autenticación */
  conPrivados?: boolean;
}

export function limite(o: ListOpts): number {
  const s = o.pageSize ?? 0;
  return s <= 0 || s > 500 ? 50 : s;
}

export function offset(o: ListOpts): number {
  const p = o.page ?? 1;
  return p <= 1 ? 0 : (p - 1) * limite(o);
}

// ── Conversión entrada ⇄ entidades (convertir.go) ──────────────────────────

type ParseRes = { valor: any; error: string | null };

export function parseInput(f: Field, v: unknown): ParseRes {
  if (v === undefined || v === null) {
    if (f.required && !f.nullable) return { valor: null, error: `el campo "${f.label}" es obligatorio` };
    return { valor: null, error: null };
  }
  if (typeof v === "boolean") {
    if (f.type !== "bool") return { valor: null, error: `valor inválido para "${f.label}"` };
    return { valor: v, error: null };
  }
  if (typeof v === "number" || typeof v === "bigint") return parseNumber(f, Number(v));
  if (v instanceof Date) return normalizeTyped(f, v);
  if (typeof v !== "string") return { valor: null, error: `tipo de entrada no soportado para "${f.label}"` };
  const s = v.trim();
  if (s === "") {
    if (f.required && !f.nullable) return { valor: null, error: `el campo "${f.label}" es obligatorio` };
    return { valor: null, error: null };
  }
  switch (f.type) {
    case "text":
    case "textarea":
    case "email":
    case "choice": {
      if (f.maxLen && [...s].length > f.maxLen) {
        return { valor: null, error: `"${f.label}" no puede exceder ${f.maxLen} caracteres` };
      }
      if (f.type === "email" && s !== "" && !s.includes("@")) {
        return { valor: null, error: `"${f.label}" no es un correo válido` };
      }
      if (f.type === "choice") {
        const err = validChoice(f, s);
        if (err) return { valor: null, error: err };
      }
      return { valor: s, error: null };
    }
    case "password":
      return { valor: s, error: null };
    case "int": {
      const n = Number(s);
      if (!Number.isFinite(n)) return { valor: null, error: `"${f.label}" debe ser un número entero` };
      return parseNumber(f, n);
    }
    case "decimal": {
      const n = Number(s.replace(",", "."));
      if (!Number.isFinite(n)) return { valor: null, error: `"${f.label}" debe ser un número` };
      return parseNumber(f, n);
    }
    case "bool": {
      const b = parseBool(s);
      if (b === null) return { valor: null, error: `"${f.label}" debe ser verdadero/falso` };
      return { valor: b, error: null };
    }
    case "date": {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) {
        return { valor: null, error: `"${f.label}" debe tener formato AAAA-MM-DD` };
      }
      return { valor: s, error: null };
    }
    case "time": {
      if (!/^\d{2}:\d{2}(:\d{2})?$/.test(s)) {
        return { valor: null, error: `"${f.label}" debe tener formato HH:MM` };
      }
      return { valor: s.length === 5 ? s + ":00" : s, error: null };
    }
    case "datetime": {
      const t = parseFechaHora(s);
      if (t === null) return { valor: null, error: `"${f.label}" debe tener formato de fecha-hora` };
      return { valor: t, error: null };
    }
    case "fk": {
      const n = Number(s);
      if (!Number.isFinite(n)) return { valor: null, error: `"${f.label}" debe ser un identificador numérico` };
      return parseNumber(f, n);
    }
  }
  return { valor: s, error: null };
}

/** Acepta RFC3339 y variantes sin zona; devuelve ISO-8601 UTC. */
export function parseFechaHora(s: string): string | null {
  const limpio = s.trim().replace(" ", "T");
  const conZona = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(limpio);
  const d = new Date(conZona ? limpio : limpio + "Z");
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function parseNumber(f: Field, n: number): ParseRes {
  switch (f.type) {
    case "int":
    case "fk": {
      const i = Math.trunc(n);
      if (f.min !== undefined && i < f.min) {
        return { valor: null, error: `"${f.label}" debe ser ≥ ${Math.round(f.min)}` };
      }
      if (f.max !== undefined && i > f.max) {
        return { valor: null, error: `"${f.label}" debe ser ≤ ${Math.round(f.max)}` };
      }
      return { valor: i, error: null };
    }
    case "decimal":
      return { valor: n, error: null };
  }
  return { valor: null, error: `campo "${f.label}" no numérico` };
}

function parseBool(s: string): boolean | null {
  const t = s.trim().toLowerCase();
  if (["true", "1", "sí", "si", "on", "yes", "x"].includes(t)) return true;
  if (["false", "0", "no", "off", "", "null"].includes(t)) return false;
  return null;
}

function validChoice(f: Field, v: string): string | null {
  if (f.choices.some((c) => c.value === v)) return null;
  return `"${v}" no es un valor válido para "${f.label}"`;
}

function normalizeTyped(f: Field, d: Date): ParseRes {
  switch (f.type) {
    case "date":
      return { valor: d.toISOString().slice(0, 10), error: null };
    case "datetime":
      return { valor: d.toISOString(), error: null };
    case "time":
      return { valor: d.toISOString().slice(11, 19), error: null };
  }
  return { valor: null, error: `tipo inválido para "${f.label}"` };
}

/** Columna física de un campo (FK → <name>_id). */
function columnaNombre(f: Field): string {
  return f.type === "fk" ? `${f.name}_id` : f.name;
}

export function idDe(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string") {
    const n = Number(v.trim());
    if (Number.isFinite(n) && v.trim() !== "") return Math.trunc(n);
  }
  return null;
}

// ── Normalización de filas leídas ──────────────────────────────────────────

/** Normaliza el valor leído de la BD al tipo interno (JSON). */
function fromSQL(f: Field, v: unknown): any {
  if (v === null || v === undefined) return null;
  switch (f.type) {
    case "int":
    case "fk":
      return typeof v === "number" ? Math.trunc(v) : Number(v);
    case "decimal":
      return typeof v === "number" ? v : Number(v);
    case "bool":
      if (typeof v === "number") return v !== 0;
      if (typeof v === "boolean") return v;
      return String(v) === "1" || String(v) === "true";
    case "date":
      return String(v).slice(0, 10);
    case "datetime": {
      const s = String(v);
      const iso = parseFechaHora(s);
      return iso ?? s;
    }
    case "time":
      return String(v).slice(0, 8);
    default:
      return typeof v === "string" ? v : String(v);
  }
}

const FIELD_ID: Field = {
  name: "id", label: "id", type: "int", required: false, choices: [], list: false,
  search: false, orderable: false, readOnly: false, autoNow: false, index: false,
  unique: false, nullable: false, onDelete: "", writeOnly: false,
};

// ── Record: identidad y etiqueta legible (record.go) ────────────────────────

function asString(v: unknown): string {
  if (typeof v === "string") return v;
  return String(v);
}

export function displayStr(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
}

/** Etiqueta legible genérica (equivalente a __str__ de Django). */
export function etiqueta(r: Rec, m: Model): string {
  // Casos especiales con lógica de negocio (como el __str__ original).
  switch (m.key) {
    case "consejos_populares": {
      const n = r["nombre"];
      if (typeof n === "string" && n !== "") return n;
      return `Consejo Popular #${r["numero"]}`;
    }
    case "circunscripciones":
      return `${r["consejo_popular_label"]} · Cir. ${r["numero"]}`;
    case "bodegas":
      return `${r["nombre"]} (${r["zona_comercial"]})`;
    case "prestaciones":
      return `Exp ${r["expediente"]} · ${r["nombre"]} · $${r["total"]}`;
    case "atendidos_saf":
      return `${r["nombre"]} · ${r["unidad_label"]}`;
    case "eventos_agenda": {
      const f = m.fields.find((x) => x.name === "tipo");
      return `${f ? etiquetaOpcionDe(f, asString(r["tipo"])) : asString(r["tipo"])} · ${r["titulo"]} (${r["fecha"]})`;
    }
  }
  const parts: string[] = [];
  for (const lf of m.labelFields) {
    if (r[lf] !== undefined && r[lf] !== null) {
      const s = displayStr(r[lf]);
      if (s !== "") parts.push(s);
    }
  }
  if (parts.length === 0) return `${m.name} #${r["id"]}`;
  return parts.join(" · ");
}

function etiquetaOpcionDe(f: Field, v: string): string {
  const c = f.choices.find((x) => x.value === v);
  return c ? c.label : v;
}

// ── Repo: sobre el EntityManager del ORM ────────────────────────────────────

export class Repo {
  constructor(
    private em: SqlEntityManager,
    private reg: { get(key: string): Model },
    /** resuelve clave → nombre de entidad MikroORM */
    private nombres: (key: string) => EntityName<object>,
  ) {}

  private entidad(m: Model): EntityName<object> {
    return this.nombres(m.key);
  }

  /** Traduce nombres JSON → nombres de propiedad (columna FK = nombre JSON). */
  private campoProp(m: Model, jsonName: string): string | null {
    if (jsonName === "id") return "id";
    const f = m.fields.find((x) => x.name === jsonName);
    return f ? f.name : null;
  }

  /** WHERE como objeto filtro MikroORM desde búsqueda/filtros/exact. */
  private where(m: Model, opts: ListOpts): Record<string, any> {
    const conds: any[] = [];
    if (opts.search && m.searchFields.length > 0) {
      const parts: any[] = [];
      for (const sf of m.searchFields) {
        const prop = this.campoProp(m, sf);
        if (!prop) continue;
        parts.push({ [prop]: { $like: `%${opts.search}%` } });
      }
      if (parts.length > 1) conds.push({ $or: parts });
      else if (parts.length === 1) conds.push(parts[0]);
    }
    for (const [name, raw] of Object.entries(opts.filters ?? {})) {
      if (raw === "") continue;
      const prop = this.campoProp(m, name);
      if (!prop) continue;
      const f = m.fields.find((x) => x.name === name);
      // choice/fk/int: igualdad exacta; texto: LIKE (comportamiento Go)
      if (f && ["choice", "fk", "int", "bool"].includes(f.type)) {
        conds.push({ [prop]: raw });
      } else {
        conds.push({ [prop]: { $like: `%${raw}%` } });
      }
    }
    for (const [name, raw] of Object.entries(opts.exact ?? {})) {
      if (raw === "") continue;
      const prop = this.campoProp(m, name);
      if (!prop) continue;
      conds.push({ [prop]: raw });
    }
    if (opts.actualizadoDesde) {
      const prop = this.campoProp(m, "actualizado_en");
      if (prop) conds.push({ [prop]: { $gte: opts.actualizadoDesde } });
    }
    if (conds.length === 0) return {};
    if (conds.length === 1) return conds[0] as Record<string, any>;
    return { $and: conds };
  }

  /** ORDER BY MikroORM desde las opciones o el orderBy del modelo. */
  private orderBy(m: Model, opts: ListOpts): Record<string, any>[] {
    const orders = opts.order && opts.order.length > 0 ? opts.order : m.orderBy;
    const parts: Record<string, any>[] = [];
    for (const o of orders) {
      const desc = o.startsWith("-");
      const name = desc ? o.slice(1) : o;
      const prop = this.campoProp(m, name);
      if (!prop) continue;
      const f = m.fields.find((x) => x.name === name);
      if (f && !f.orderable && name !== "id") continue;
      // los FK ordenan por su columna (prop = nombre JSON = columna _id)
      parts.push({ [prop]: desc ? "desc" : "asc" });
    }
    parts.push({ id: "asc" });
    return parts;
  }

  /** Campos a seleccionar: id + campos (writeOnly solo con conPrivados). */
  private seleccion(m: Model, conPrivados: boolean): string[] {
    const cols: string[] = ["id"];
    for (const f of m.fields) {
      if (f.writeOnly && !conPrivados) continue;
      cols.push(f.name);
    }
    return cols;
  }

  /** Normaliza una fila cruda del QB al registro JSON interno. */
  private escanear(m: Model, fila: Rec, conPrivados: boolean): Rec {
    const rec: Rec = { id: idDe(fila["id"]) ?? 0 };
    for (const f of m.fields) {
      if (f.writeOnly && !conPrivados) continue;
      if (f.name in fila) rec[f.name] = fromSQL(f, fila[f.name]);
    }
    return rec;
  }

  /** Lista: página de registros + total de coincidencias. */
  async listar(m: Model, opts: ListOpts): Promise<{ filas: Rec[]; total: number }> {
    const where = this.where(m, opts);
    const total = await this.em.count(this.entidad(m), where as never);
    const qb = this.em.createQueryBuilder(this.entidad(m))
      .select(this.seleccion(m, opts.conPrivados ?? false) as never)
      .where(where as never)
      .orderBy(this.orderBy(m, opts) as never)
      .limit(limite(opts))
      .offset(offset(opts));
    const crudas = (await qb.execute("all")) as Rec[];
    const filas = (crudas as Rec[]).map((fila) => this.escanear(m, fila, opts.conPrivados ?? false));
    await this.resolverEtiquetasFK(m, filas);
    return { filas, total: Number(total) };
  }

  async obtener(m: Model, id: number): Promise<Rec | null> {
    return this.getDetalle(m, id, false);
  }

  async obtenerConPrivados(m: Model, id: number): Promise<Rec | null> {
    return this.getDetalle(m, id, true);
  }

  private async getDetalle(m: Model, id: number, conPrivados: boolean): Promise<Rec | null> {
    const qb = this.em.createQueryBuilder(this.entidad(m))
      .select(this.seleccion(m, conPrivados) as never)
      .where({ id } as never)
      .limit(1);
    const crudas = (await qb.execute("all")) as Rec[];
    if (crudas.length === 0) return null;
    const rec = this.escanear(m, crudas[0], conPrivados);
    await this.resolverEtiquetasFK(m, [rec]);
    return rec;
  }

  async contar(m: Model): Promise<number> {
    return Number(await this.em.count(this.entidad(m), {}));
  }

  async insertar(m: Model, rec: Rec): Promise<number> {
    // Datos con claves de propiedad (nombres JSON), tal como el ORM espera
    const data: Rec = {};
    for (const f of m.fields) {
      if (!(f.name in rec)) continue;
      data[f.name] = toSQL(f, rec[f.name]);
    }
    if (Object.keys(data).length === 0) throw new Error(`sin campos para insertar en ${m.table}`);
    try {
      const id = await this.em.insert(this.entidad(m), data as never);
      return Number(id);
    } catch (e) {
      throw amableDup(e, m);
    }
  }

  async actualizar(m: Model, id: number, rec: Rec): Promise<void> {
    const data: Rec = {};
    for (const f of m.fields) {
      if (!(f.name in rec)) continue;
      data[f.name] = toSQL(f, rec[f.name]);
    }
    if (Object.keys(data).length === 0) return;
    try {
      await this.em.nativeUpdate(this.entidad(m), { id } as never, data as never);
    } catch (e) {
      throw amableDup(e, m);
    }
  }

  async eliminar(m: Model, id: number): Promise<Rec | null> {
    const old = await this.obtener(m, id);
    if (!old) return null;
    await this.em.nativeDelete(this.entidad(m), { id } as never);
    return old;
  }

  /** Resuelve etiquetas de claves foráneas en lote: añade <campo>_label. */
  async resolverEtiquetasFK(m: Model, recs: Rec[]): Promise<void> {
    for (const f of m.fields) {
      if (f.type !== "fk" || !f.fkModel) continue;
      let target: Model;
      try {
        target = this.reg.get(f.fkModel);
      } catch {
        continue;
      }
      const ids = new Set<number>();
      for (const rec of recs) {
        if (rec[f.name] !== undefined && rec[f.name] !== null) {
          const n = idDe(rec[f.name]);
          if (n !== null) ids.add(n);
        }
      }
      if (ids.size === 0) continue;
      // etiqueta legible del destino por sus labelFields (una consulta)
      const props = target.labelFields
        .map((lf) => this.campoProp(target, lf))
        .filter((p): p is string => p !== null);
      if (props.length === 0) props.push("id");
      const qb = this.em.createQueryBuilder(this.entidad(target))
        .select(["id", ...props] as never)
        .where({ id: { $in: [...ids] } } as never);
      const filas = (await qb.execute("all")) as Rec[];
      const labels = new Map<number, string>();
      for (const fila of filas) {
        const id = idDe(fila["id"]) ?? 0;
        const parts: string[] = [];
        for (const p of props) {
          const s = displayStr(fila[p]);
          if (s !== "") parts.push(s);
        }
        labels.set(id, parts.length > 0 ? parts.join(" · ") : `#${id}`);
      }
      for (const rec of recs) {
        const n = rec[f.name] !== undefined && rec[f.name] !== null ? idDe(rec[f.name]) : null;
        rec[`${f.name}_label`] = n !== null ? (labels.get(n) ?? "") : "";
      }
    }
  }
}

/** Traduce errores de unicidad a mensajes claros. */
function amableDup(e: unknown, m: Model): Error {
  const msg = e instanceof Error ? e.message : String(e);
  if (msg.includes("UNIQUE constraint") || msg.includes("duplicate key") || msg.includes("already exists")) {
    return new Error(`violación de unicidad en ${m.name}: ya existe un registro con esos datos únicos`);
  }
  return e instanceof Error ? e : new Error(msg);
}

/** Convierte el valor interno al valor que el ORM persiste. */
function toSQL(f: Field, v: any): unknown {
  if (v === null || v === undefined) return null;
  if (f.type === "bool") return v === true || v === "true" ? 1 : 0;
  return v;
}
