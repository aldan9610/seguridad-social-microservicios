// tipos.ts — metadatos del dominio: tipos de campo, modelo y registro
// (puerto de internal/domain: field.go, modelo.go, registro.go).

export type TipoCampo =
  | "text"
  | "textarea"
  | "password"
  | "email"
  | "int"
  | "decimal"
  | "bool"
  | "date"
  | "datetime"
  | "time"
  | "choice"
  | "fk";

/** Opción de un campo tipo choice. */
export interface Opcion {
  value: string;
  label: string;
}

/** Metadatos de un campo (equivalente a models.CharField de Django). */
export interface Field {
  /** nombre JSON (los FK usan <name>_id como columna en BD) */
  name: string;
  /** verbose_name en español */
  label: string;
  type: TipoCampo;
  /** opciones para type === "choice" */
  choices: Opcion[];
  /** clave del modelo destino para type === "fk" */
  fkModel?: string;
  required: boolean;
  maxLen?: number;
  help?: string;
  /** valor por defecto como cadena; se parsea por tipo */
  default?: string;
  /** mostrar en la changelist del panel */
  list: boolean;
  /** campo buscable */
  search: boolean;
  /** ordenable */
  orderable: boolean;
  /** solo lectura (sellos automáticos) */
  readOnly: boolean;
  /** datetime sellado por el sistema */
  autoNow: boolean;
  index: boolean;
  unique: boolean;
  nullable: boolean;
  /** CASCADE | PROTECT | SET_NULL para type === "fk" */
  onDelete: string;
  /** no se serializa al leer (password) */
  writeOnly: boolean;
  min?: number;
  max?: number;
}

/** Columna en base de datos (FK → <name>_id). */
export function columnaBD(f: Field): string {
  return f.type === "fk" ? `${f.name}_id` : f.name;
}

/** Etiqueta legible de un valor choice. */
export function etiquetaOpcion(f: Field, v: string): string {
  for (const c of f.choices) if (c.value === v) return c.label;
  return v;
}

/** Acción de borrado normalizada (por defecto PROTECT). */
export function accionBorrado(f: Field): string {
  return f.onDelete || "PROTECT";
}

/** Metadatos de un modelo completo (equivalente a Model de Django). */
export interface Model {
  /** clave URL (ej. "prestaciones") */
  key: string;
  /** app de origen (ej. "prestaciones") */
  app: string;
  /** nombre singular legible */
  name: string;
  namePlural: string;
  /** tabla en BD */
  table: string;
  icono: string;
  fields: Field[];
  /** orden por defecto (desc con prefijo -) */
  orderBy: string[];
  searchFields: string[];
  /** campos que componen la etiqueta legible */
  labelFields: string[];
  /** aparece en índices y menús */
  menu: boolean;
  /** escrito por el sistema (logentries): sin alta/cambio/baja */
  soloLectura: boolean;
  /** modelo de administración: no se muestra en la app pública */
  interno: boolean;
  /** unicidad compuesta (columnas) */
  uniqueTogether?: string[][];
  /** restricción única parcial: columnas + condición SQL */
  partialUnique?: string[];
  partialWhere?: string;
}

/** Busca un campo por nombre. */
export function campo(m: Model, name: string): Field | undefined {
  return m.fields.find((f) => f.name === name);
}

/** Campos que el usuario puede escribir (sin readonly/autonow). */
export function camposEditables(m: Model): Field[] {
  return m.fields.filter((f) => !f.readOnly && !f.autoNow);
}

/** Definiciones de los campos marcados para la changelist. */
export function camposLista(m: Model): Field[] {
  return m.fields.filter((f) => f.list);
}

/** Colección de modelos del sistema. */
export class Registro {
  private models = new Map<string, Model>();
  private keys: string[] = [];

  /** Añade un modelo (falla si la clave está duplicada). */
  register(m: Model): void {
    if (this.models.has(m.key)) throw new Error(`modelo duplicado: ${m.key}`);
    this.models.set(m.key, m);
    this.keys.push(m.key);
  }

  /** Modelo por clave URL. */
  get(key: string): Model {
    const m = this.models.get(key);
    if (!m) throw new Error(`modelo desconocido: ${key}`);
    return m;
  }

  mustGet(key: string): Model {
    return this.get(key);
  }

  existe(key: string): boolean {
    return this.models.has(key);
  }

  /** Todos los modelos ordenados por clave. */
  all(): Model[] {
    return [...this.keys].sort().map((k) => this.models.get(k)!);
  }

  /** Modelos marcados para menús/index. */
  menuModels(): Model[] {
    return this.all().filter((m) => m.menu);
  }

  /** Modelos de menú visibles en la app pública (excluye internos). */
  menuModelsPublico(): Model[] {
    return this.all().filter((m) => m.menu && !m.interno);
  }

  /** Agrupa los modelos por app para el índice del panel. */
  groupByApp(): Map<string, Model[]> {
    const groups = new Map<string, Model[]>();
    for (const m of this.all()) {
      const g = groups.get(m.app);
      if (g) g.push(m);
      else groups.set(m.app, [m]);
    }
    return groups;
  }

  /** Claves registradas, ordenadas. */
  clavesRegistradas(): string[] {
    return [...this.keys].sort();
  }
}

/** Humaniza un snake_case a título (para encabezados). */
export function nombreHumano(s: string): string {
  return s
    .split("_")
    .map((p) => (p.length > 0 ? p[0].toUpperCase() + p.slice(1) : p))
    .join(" ");
}

/** Títulos legibles de las apps para índices y menús. */
export const APP_TITLES: Record<string, string> = {
  cuentas: "Cuentas",
  catalogos: "Catálogos territoriales",
  prestaciones: "Prestaciones monetarias",
  saf: "Servicio de Atención a la Familia",
  modulo: "Módulo alimentario «por una vez»",
  agenda: "Agenda de trabajo social",
  inventario: "Inventario municipal",
  mapa: "Mapa territorial",
  tutoriales: "Tutoriales y documentación",
  auditoria: "Auditoría e historial",
};

export const APP_ORDER = [
  "cuentas",
  "catalogos",
  "prestaciones",
  "saf",
  "modulo",
  "agenda",
  "inventario",
  "mapa",
  "tutoriales",
  "auditoria",
];

/** Valores del action_flag de Django. */
export const ACCION_ADICION = "1";
export const ACCION_EDICION = "2";
export const ACCION_ELIMINACION = "3";

export const APP_AUDITORIA = "auditoria";

/** Sellos temporales de sincronización incremental. */
export const SELLO_CREADO = "creado_en";
export const SELLO_ACTUALIZADO = "actualizado_en";
