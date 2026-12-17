// bd.ts — acceso a bases de datos SQLite/libSQL con una única interfaz y un
// único cliente (@libsql/client): `file:` para desarrollo local (incluido
// Bun) y Turso (libsql://) en producción. El «dialecto único» del puerto.

import { columnaBD, type Field, type Model, Registro } from "./tipos.js";

export type Rec = Record<string, any>;

export interface ResultadoSQL {
  filas: Rec[];
  cambios: number;
  ultimoId?: number;
}

/** Interfaz común de base de datos (archivo local o Turso remota). */
export interface BD {
  readonly url: string;
  readonly motor: "libsql";
  ejecutar(sql: string, params?: unknown[]): Promise<ResultadoSQL>;
  /** Ejecuta varias sentencias DDL en secuencia. */
  ejecutarDDL(sentencias: string[]): Promise<void>;
  cerrar(): Promise<void>;
}

export interface ConfigBD {
  /** Ruta de archivo (desarrollo) o URL de Turso (libsql://…/https://…) */
  url: string;
  /** Token de Turso (opcional para archivos locales) */
  authToken?: string;
}

async function abrirLibSQL(url: string, authToken?: string): Promise<BD> {
  const { createClient } = await import("@libsql/client");
  const cliente = createClient({ url, authToken });
  const esArchivo = url.startsWith("file:") && !url.includes(":memory:");
  if (esArchivo) {
    // concurrencia y escritura inmediata en archivos locales
    await cliente.execute("PRAGMA journal_mode = WAL").catch(() => undefined);
    await cliente.execute("PRAGMA busy_timeout = 5000").catch(() => undefined);
  }
  return {
    url,
    motor: "libsql",
    async ejecutar(sql, params = []) {
      const res = await cliente.execute({ sql, args: params as never[] });
      const filas = res.rows.map((row) => {
        const obj: Rec = {};
        for (const col of res.columns) obj[col] = (row as Rec)[col];
        return obj;
      });
      return {
        filas,
        cambios: res.rowsAffected,
        ultimoId: res.lastInsertRowid != null ? Number(res.lastInsertRowid) : undefined,
      };
    },
    async ejecutarDDL(sentencias) {
      for (const s of sentencias) await cliente.execute(s);
    },
    async cerrar() {
      cliente.close();
    },
  };
}

/** Abre la base de datos según la URL: archivo local (file:) o Turso remota
 * (libsql:// / https:// / wss://). El mismo cliente para ambos casos. */
export async function abrirBD(cfg: ConfigBD): Promise<BD> {
  const url = cfg.url.trim();
  if (/^(libsql|https?|wss?|ws):/i.test(url)) return abrirLibSQL(url, cfg.authToken);
  const ruta = url.replace(/^file:/, "");
  const destino = ruta === ":memory:" ? "file::memory:" : `file:${ruta}`;
  return abrirLibSQL(destino, cfg.authToken);
}

// ── DDL desde los metadatos (port de database/dialect.go + migrate.go) ──────

/** Tipo de columna SQLite para un campo. */
function tipoSQLite(f: Field): string {
  switch (f.type) {
    case "int":
    case "bool":
    case "fk":
      return "INTEGER";
    case "decimal":
      return "REAL";
    case "date":
    case "datetime":
    case "time":
      return "TEXT";
    default:
      return "TEXT"; // SQLite no aplica longitudes: son informativas
  }
}

function q(ident: string): string {
  if (/[`"()]/.test(ident)) return ident;
  return "`" + ident + "`";
}

/** Genera el DDL idempotente (CREATE TABLE/INDEX IF NOT EXISTS) del registro.
 * Igual que en el monolito Go, la integridad referencial la resuelve la capa
 * de servicio (PROTECT/CASCADE/SET_NULL recursivo), no el motor. */
export function generarDDL(reg: Registro): string[] {
  const stmts: string[] = [];
  for (const m of reg.all()) {
    const cols: string[] = [];
    for (const f of m.fields) {
      let col = `${q(columnaBD(f))} ${tipoSQLite(f)}`;
      if (f.required && !f.nullable) col += " NOT NULL";
      else if (f.nullable) col += " NULL";
      if (f.unique) col += " UNIQUE";
      cols.push(col);
    }
    for (const ut of m.uniqueTogether ?? []) {
      cols.push(`UNIQUE (${ut.map((c) => q(c)).join(", ")})`);
    }
    stmts.push(
      `CREATE TABLE IF NOT EXISTS ${q(m.table)} (\n  ${q("id")} INTEGER PRIMARY KEY AUTOINCREMENT,\n  ${cols.join(",\n  ")}\n)`,
    );
    for (const f of m.fields) {
      if (f.index) {
        stmts.push(
          `CREATE INDEX IF NOT EXISTS ${q(`idx_${m.table}_${columnaBD(f)}`)} ON ${q(m.table)}(${q(columnaBD(f))})`,
        );
      }
    }
    if (m.partialUnique?.length) {
      stmts.push(
        `CREATE UNIQUE INDEX IF NOT EXISTS ${q(`uq_${m.table}_parcial`)} ON ${q(m.table)}(${m.partialUnique.map((c) => q(c)).join(", ")}) WHERE ${m.partialWhere}`,
      );
    }
  }
  return stmts;
}

/** Completa tablas ya existentes con las columnas nuevas (ALTER TABLE ADD
 * COLUMN); CREATE TABLE IF NOT EXISTS no toca las tablas previas. */
export async function completarColumnas(bd: BD, reg: Registro): Promise<void> {
  for (const m of reg.all()) {
    const res = await bd.ejecutar(`PRAGMA table_info(${q(m.table)})`);
    const existentes = new Set(res.filas.map((f) => String(f["name"])));
    if (existentes.size === 0) continue; // la tabla aún no existe
    for (const f of m.fields) {
      if (existentes.has(columnaBD(f))) continue;
      await bd.ejecutar(`ALTER TABLE ${q(m.table)} ADD COLUMN ${q(columnaBD(f))} ${tipoSQLite(f)}`);
    }
  }
}

/** Migra el esquema: crea lo que falte y completa columnas. Idempotente. */
export async function migrar(bd: BD, reg: Registro): Promise<void> {
  await bd.ejecutarDDL(generarDDL(reg));
  await completarColumnas(bd, reg);
}

/** DROP TABLE en orden inverso (para restaurar snapshots y pruebas). */
export async function vaciarTablas(bd: BD, reg: Registro): Promise<void> {
  const todas = reg.all();
  for (let i = todas.length - 1; i >= 0; i--) {
    await bd.ejecutar(`DROP TABLE IF EXISTS ${q(todas[i].table)}`);
  }
}
