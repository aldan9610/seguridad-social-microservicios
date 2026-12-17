// repo.ts — repositorio genérico CRUD sobre la BD (port de internal/repo:
// consulta.go, crud.go, convertir.go, fk.go, opts.go, record.go).
// Todo el SQL se construye desde los metadatos del registro, igual que en el
// monolito Go: un único motor de consultas para los 23 modelos.

import type { BD, Rec } from "./bd.js";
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

// ── Conversión entrada ⇄ SQL (convertir.go) ─────────────────────────────────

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

/** Convierte el valor interno al valor que se pasa al driver. */
function toSQL(f: Field, v: any): unknown {
  if (v === null || v === undefined) return null;
  if (f.type === "bool") return v ? 1 : 0;
  if (f.type === "fk" || f.type === "int") return typeof v === "bigint" ? Number(v) : v;
  if (v instanceof Date) return f.type === "datetime" ? v.toISOString() : v;
  return v;
}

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

// ── Construcción de cláusulas (consulta.go) ─────────────────────────────────

class Builder {
  sb = "";
  args: unknown[] = [];
  add(v: unknown): string {
    this.args.push(v);
    return "?";
  }
  s(str: string): void {
    this.sb += str;
  }
}

function quote(ident: string): string {
  if (/[`"()]/.test(ident)) return ident;
  return "`" + ident + "`";
}

/** Traduce nombres JSON → columnas reales de BD. */
function tableCol(m: Model, jsonName: string): string | null {
  if (jsonName === "id") return "id";
  const f = m.fields.find((x) => x.name === jsonName);
  return f ? columnaNombre(f) : null;
}

const FIELD_ID: Field = {
  name: "id", label: "id", type: "int", required: false, choices: [], list: false,
  search: false, orderable: false, readOnly: false, autoNow: false, index: false,
  unique: false, nullable: false, onDelete: "", writeOnly: false,
};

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

// ── Repo ────────────────────────────────────────────────────────────────────

export class Repo {
  constructor(
    private bd: BD,
    private reg: { get(key: string): Model },
  ) {}

  /** WHERE a partir de búsqueda y filtros. */
  private whereClause(b: Builder, m: Model, opts: ListOpts): void {
    const conds: string[] = [];
    if (opts.search && m.searchFields.length > 0) {
      const parts: string[] = [];
      for (const sf of m.searchFields) {
        const col = tableCol(m, sf);
        if (!col) continue;
        parts.push(`LOWER(${quote(col)}) LIKE LOWER(${b.add("%" + opts.search + "%")})`);
      }
      if (parts.length > 0) conds.push(`(${parts.join(" OR ")})`);
    }
    for (const [name, raw] of Object.entries(opts.filters ?? {})) {
      if (raw === "") continue;
      const col = tableCol(m, name);
      if (!col) continue;
      const f = m.fields.find((x) => x.name === name);
      if (f && f.type === "choice") {
        conds.push(`${quote(col)} = ${b.add(raw)}`);
        continue;
      }
      conds.push(`${quote(col)} = ${b.add(raw)}`);
    }
    for (const [name, raw] of Object.entries(opts.exact ?? {})) {
      if (raw === "") continue;
      const col = tableCol(m, name);
      if (!col) continue;
      conds.push(`${quote(col)} = ${b.add(raw)}`);
    }
    if (opts.actualizadoDesde) {
      const col = tableCol(m, "actualizado_en");
      if (col) conds.push(`${quote(col)} >= ${b.add(opts.actualizadoDesde)}`);
    }
    if (conds.length > 0) b.s(" WHERE " + conds.join(" AND "));
  }

  private orderClause(m: Model, opts: ListOpts): string {
    const orders = opts.order && opts.order.length > 0 ? opts.order : m.orderBy;
    const parts: string[] = [];
    for (const o of orders) {
      const desc = o.startsWith("-");
      const name = desc ? o.slice(1) : o;
      const col = tableCol(m, name);
      if (!col) continue;
      const f = m.fields.find((x) => x.name === name);
      if (f && !f.orderable && name !== "id") continue;
      parts.push(`${quote(col)} ${desc ? "DESC" : "ASC"}`);
    }
    parts.push(`${quote("id")} ASC`);
    return parts.join(", ");
  }

  /** SELECT: excluye campos writeOnly (hash bcrypt) salvo para la autenticación. */
  private columnasSelect(m: Model, conPrivados: boolean): string {
    let out = quote("id");
    for (const f of m.fields) {
      if (f.writeOnly && !conPrivados) continue;
      out += ", " + quote(columnaNombre(f));
    }
    return out;
  }

  private scanRow(cols: string[], vals: unknown[], m: Model): Rec {
    const rec: Rec = {};
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      const v = vals[i];
      if (c === "id") {
        rec["id"] = fromSQL(FIELD_ID, v);
        continue;
      }
      const f = m.fields.find((x) => columnaNombre(x) === c);
      if (f) rec[f.name] = fromSQL(f, v);
      else rec[c] = v;
    }
    return rec;
  }

  private async consultar(qs: string, args: unknown[], m: Model): Promise<Rec[]> {
    const res = await this.bd.ejecutar(qs, args);
    return res.filas.map((fila) => this.scanRow(Object.keys(fila), Object.values(fila), m));
  }

  /** Lista: página de registros + total de coincidencias. */
  async listar(m: Model, opts: ListOpts): Promise<{ filas: Rec[]; total: number }> {
    const cb = new Builder();
    cb.s(`SELECT COUNT(*) AS total FROM ${quote(m.table)}`);
    this.whereClause(cb, m, opts);
    const cres = await this.bd.ejecutar(cb.sb, cb.args);
    const total = Number(cres.filas[0]?.["total"] ?? 0);

    const lb = new Builder();
    lb.s(`SELECT ${this.columnasSelect(m, opts.conPrivados ?? false)} FROM ${quote(m.table)}`);
    this.whereClause(lb, m, opts);
    lb.s(` ORDER BY ${this.orderClause(m, opts)}`);
    lb.s(` LIMIT ${limite(opts)} OFFSET ${offset(opts)}`);
    const filas = await this.consultar(lb.sb, lb.args, m);
    await this.resolverEtiquetasFK(m, filas);
    return { filas, total };
  }

  async obtener(m: Model, id: number): Promise<Rec | null> {
    return this.getDetalle(m, id, false);
  }

  async obtenerConPrivados(m: Model, id: number): Promise<Rec | null> {
    return this.getDetalle(m, id, true);
  }

  private async getDetalle(m: Model, id: number, conPrivados: boolean): Promise<Rec | null> {
    const q = `SELECT ${this.columnasSelect(m, conPrivados)} FROM ${quote(m.table)} WHERE ${quote("id")} = ?`;
    const recs = await this.consultar(q, [id], m);
    if (recs.length === 0) return null;
    await this.resolverEtiquetasFK(m, recs);
    return recs[0];
  }

  async contar(m: Model): Promise<number> {
    const res = await this.bd.ejecutar(`SELECT COUNT(*) AS c FROM ${quote(m.table)}`);
    return Number(res.filas[0]?.["c"] ?? 0);
  }
  async insertar(m: Model, rec: Rec): Promise<number> {
    const cols: string[] = [];
    const args: unknown[] = [];
    for (const f of m.fields) {
      if (!(f.name in rec)) continue;
      cols.push(quote(columnaNombre(f)));
      args.push(toSQL(f, rec[f.name]));
    }
    if (cols.length === 0) throw new Error(`sin campos para insertar en ${m.table}`);
    const q = `INSERT INTO ${quote(m.table)} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
    try {
      const res = await this.bd.ejecutar(q, args);
      return res.ultimoId ?? 0;
    } catch (e) {
      throw amableDup(e, m);
    }
  }

  async actualizar(m: Model, id: number, rec: Rec): Promise<void> {
    const sets: string[] = [];
    const args: unknown[] = [];
    for (const f of m.fields) {
      if (!(f.name in rec)) continue;
      sets.push(`${quote(columnaNombre(f))} = ?`);
      args.push(toSQL(f, rec[f.name]));
    }
    if (sets.length === 0) return;
    args.push(id);
    const q = `UPDATE ${quote(m.table)} SET ${sets.join(", ")} WHERE ${quote("id")} = ?`;
    try {
      await this.bd.ejecutar(q, args);
    } catch (e) {
      throw amableDup(e, m);
    }
  }

  async eliminar(m: Model, id: number): Promise<Rec | null> {
    const old = await this.obtener(m, id);
    if (!old) return null;
    await this.bd.ejecutar(`DELETE FROM ${quote(m.table)} WHERE ${quote("id")} = ?`, [id]);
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
      const labelCols = target.labelFields
        .map((lf) => tableCol(target, lf))
        .filter((c): c is string => c !== null);
      if (labelCols.length === 0) labelCols.push("id");
      const lista = [...ids].join(",");
      const q = `SELECT ${quote("id")}, ${labelCols.map(quote).join(", ")} FROM ${quote(target.table)} WHERE ${quote("id")} IN (${lista})`;
      const res = await this.bd.ejecutar(q);
      const labels = new Map<number, string>();
      for (const fila of res.filas) {
        const id = idDe(fila["id"]) ?? 0;
        const parts: string[] = [];
        for (const lc of labelCols) {
          const s = displayStr(fila[lc]);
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
