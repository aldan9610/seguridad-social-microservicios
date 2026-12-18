// orm.ts — MikroORM como motor de persistencia del nucleo: las entidades se
// generan DINÁMICAMENTE desde el registro de metadatos de los 23 modelos con
// EntitySchema (sin decoradores), igual que la filosofía del monolito Go,
// donde un único motor servía todos los modelos.
//
// Decisiones deliberadas:
// - FK como columna plana (<campo>_id INTEGER): la integridad referencial
//   (PROTECT/CASCADE/SET_NULL) la resuelve la capa de servicio, como en el
//   monolito; MikroORM no gestiona relaciones aquí.
// - El esquema lo crea/actualiza el SchemaGenerator del ORM (migrarORM()).
// - Turso remoto: dbName = libsql://… y password = authToken.

import {
  EntitySchema, MikroORM, type EntityManager, type EntityName,
} from "@mikro-orm/libsql";
import type { Model, Registro } from "./tipos.js";
import { columnaBD } from "./tipos.js";
import type { BD, Rec, ResultadoSQL } from "./bd.js";

/** Nombre de entidad MikroORM de un modelo (PascalCase de su clave). */
export function nombreEntidad(key: string): string {
  const parts = key.split("_");
  return parts.map((p) => (p.length > 0 ? p[0].toUpperCase() + p.slice(1) : p)).join("");
}

function tipoMikro(f: { type: string }): string {
  switch (f.type) {
    case "int":
    case "bool":
    case "fk":
    case "decimal":
      return "number";
    default:
      return "string"; // text, textarea, password, email, date, datetime, time, choice
  }
}

/** Tipos de columna SQLite del ORM para un campo. */
function tiposColumna(f: Model["fields"][number]): string[] {
  switch (f.type) {
    case "int":
    case "bool":
    case "fk":
      return ["INTEGER"];
    case "decimal":
      return ["REAL"];
    default:
      return ["TEXT"];
  }
}

const cacheEntidades = new WeakMap<Registro, EntitySchema<any>[]>();

/** Genera el EntitySchema de un modelo (columna por campo + id PK). */
function entidadDe(m: Model): EntitySchema<any> {
  const properties: Record<string, any> = {
    id: { type: "number", primary: true, autoincrement: true, fieldName: "id" },
  };
  for (const f of m.fields) {
    const p: Record<string, any> = {
      type: tipoMikro(f),
      fieldName: columnaBD(f),
      columnTypes: tiposColumna(f),
    };
    if (f.type === "bool" && f.default !== undefined) {
      p.default = f.default === "true";
    } else if (f.default !== undefined && f.default !== "") {
      p.default = f.default;
    }
    if (f.required && !f.nullable) {
      // NOT NULL solo para obligatorios (el resto admite NULL, como el DDL
      // manual del puerto Go: `required && !nullable → NOT NULL`)
    } else {
      p.nullable = true;
    }
    if (f.unique) p.unique = true;
    if (f.writeOnly) p.hidden = true; // password: fuera de serializaciones
    properties[f.name] = p;
  }
  const esquema = new EntitySchema({
    name: nombreEntidad(m.key),
    tableName: m.table,
    properties,
  });
  // índices y únicos (simples, compuestos y parcial con predicado WHERE)
  for (const f of m.fields) {
    if (f.index) {
      esquema.addIndex({ name: `idx_${m.table}_${columnaBD(f)}`, properties: [f.name] });
    }
  }
  for (const [i, cols] of (m.uniqueTogether ?? []).entries()) {
    // los metadatos guardan columnas (<name>_id); el ORM quiere propiedades
    const props = cols.map((c) => {
      const f = m.fields.find((x) => columnaBD(x) === c);
      return f ? f.name : c;
    });
    esquema.addUnique({ name: `uq_${m.table}_${i}`, properties: props as never });
  }
  if (m.partialUnique?.length) {
    // columnas → propiedades, igual que uniqueTogether
    const props = m.partialUnique.map((c) => {
      const f = m.fields.find((x) => columnaBD(x) === c);
      return f ? f.name : c;
    });
    esquema.addUnique({
      name: `uq_${m.table}_parcial`,
      properties: props as never,
      where: m.partialWhere,
    } as never);
  }
  return esquema;
}

/** Devuelve (creando una vez) las entidades del registro. */
export function entidadesDe(reg: Registro): EntitySchema<any>[] {
  let lista = cacheEntidades.get(reg);
  if (!lista) {
    lista = reg.all().map(entidadDe);
    cacheEntidades.set(reg, lista);
  }
  return lista;
}

export interface ConfigORM {
  /** ruta de archivo local, ":memory:" o URL libsql:// de Turso */
  url: string;
  /** token de Turso (remoto) */
  authToken?: string;
}

/** Normaliza la URL para el driver libsql de MikroORM. */
function urlDriver(url: string): string {
  const u = url.trim();
  if (u === ":memory:") return ":memory:";
  if (/^(libsql|https?|wss?|ws):/i.test(u)) return u; // remoto tal cual
  return u.replace(/^file:/, ""); // ruta de archivo sin prefijo
}

/** Inicializa MikroORM con las entidades del registro. */
export async function iniciarORM(reg: Registro, cfg: ConfigORM): Promise<MikroORM> {
  return MikroORM.init({
    dbName: urlDriver(cfg.url),
    password: cfg.authToken,
    entities: entidadesDe(reg),
    validate: false,
    allowGlobalContext: true, // el Repo solo usa métodos nativos (sin identity map)
    schemaGenerator: { createForeignKeyConstraints: false },
  } as never);
}

/** Crea el esquema con el SchemaGenerator del ORM. Idempotente: si la BD
 * ya tiene tablas usa update() seguro (BD fresca → create, con datos →
 * update sin borrar nada), porque create() no emite IF NOT EXISTS y falla
 * si el esquema ya existe (mcp tras el api sobre la misma BD). */
export async function migrarORM(orm: MikroORM): Promise<void> {
  const conn = orm.em.getConnection();
  const res = await conn.execute("select name from sqlite_master where type = 'table' and name != 'sqlite_sequence'" as never, [] as never, "all" as never);
  const tablas = Array.isArray(res) ? res.length : 0;
  if (tablas === 0) {
    await orm.schema.create();
  } else {
    await orm.schema.update({ safe: true, dropTables: false });
  }
}

/** Actualiza el esquema de forma segura (BD con datos; sin borrar tablas). */
export async function actualizarORM(orm: MikroORM): Promise<void> {
  await orm.schema.update({ safe: true, dropTables: false });
}

/** DROP TABLE de todas las entidades (pruebas/restaurar snapshots). */
export async function vaciarORM(orm: MikroORM): Promise<void> {
  await orm.schema.drop({ dropDb: false });
}

/** Fachada BD (interfaz clásica del nucleo) sobre la conexión del ORM. */
export function fachadaBD(orm: MikroORM, url: string): BD {
  const conn = orm.em.getConnection();
  const urlFinal = url.trim();
  return {
    url: urlFinal,
    motor: "libsql",
    async ejecutar(sql: string, params: unknown[] = []): Promise<ResultadoSQL> {
      const res = await conn.execute(sql, params as never[]);
      const filas = (Array.isArray(res) ? res : (res as Rec).rows ?? []) as Rec[];
      const cambios = Array.isArray(res) ? 0 : Number((res as Rec).numAffectedRows ?? 0);
      const ultimo = Array.isArray(res) ? undefined : (res as Rec).insertId;
      return {
        filas,
        cambios,
        ultimoId: ultimo != null ? Number(ultimo) : undefined,
      };
    },
    async ejecutarDDL(sentencias: string[]): Promise<void> {
      for (const s of sentencias) await conn.execute(s);
    },
    async cerrar(): Promise<void> {
      await orm.close(true);
    },
  };
}

/** Contexto completo del nucleo sobre MikroORM. */
export interface NucleoORM {
  orm: MikroORM;
  em: EntityManager;
  /** clave de modelo → nombre de entidad MikroORM */
  entidad(key: string): EntityName<object>;
  bd: BD;
}

/** Monta el contexto: ORM + mapa de entidades + fachada BD. */
export function contexto(orm: MikroORM, reg: Registro, url: string): NucleoORM {
  const nombres = new Map<string, string>();
  for (const m of reg.all()) nombres.set(m.key, nombreEntidad(m.key));
  return {
    orm,
    em: orm.em,
    entidad(key: string): EntityName<object> {
      const n = nombres.get(key);
      if (!n) throw new Error(`modelo desconocido: ${key}`);
      return n as unknown as EntityName<object>;
    },
    bd: fachadaBD(orm, url),
  };
}
