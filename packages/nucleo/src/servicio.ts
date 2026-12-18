// servicio.ts — capa de servicio: reglas de negocio sobre el repositorio
// (port de internal/service: service.go, crud.go, hooks.go, permisos.go,
// validar.go, sellos.go, auditoria.go).

import bcrypt from "bcryptjs";
import type { BD, Rec } from "./bd.js";
import {
  ACCION_ADICION, ACCION_EDICION, ACCION_ELIMINACION, accionBorrado, campo as campoDe,
  type Model,
} from "./tipos.js";
import { clasificarSituacion, clasificarTipo, slugify } from "./campos.js";
import { etiqueta, idDe, parseInput, Repo, type ListOpts } from "./repo.js";
import type { EntityName, SqlEntityManager } from "@mikro-orm/libsql";

// ── Tipos compartidos ───────────────────────────────────────────────────────

/** Quien ejecuta la operación (para el LogEntry). */
export interface Actor {
  id: number;
  username: string;
}

/** Contexto de operación: actor de auditoría y silenciamiento del log. */
export interface Opc {
  actor?: Actor;
  sinAuditoria?: boolean;
}

/** Contexto que reciben los hooks (equivalente a save/delete de Django). */
export interface HookCtx {
  svc: Servicio;
  opc: Opc;
  m: Model;
  isNew: boolean;
  old: Rec | null;
  data: Rec;
}

export interface Hooks {
  beforeSave?(h: HookCtx): Promise<void>;
  afterSave?(h: HookCtx): Promise<void>;
  afterDelete?(h: HookCtx): Promise<void>;
}

/** Permisos efectivos de un usuario sobre un modelo. */
export interface Permiso {
  ver: boolean;
  crear: boolean;
  editar: boolean;
  eliminar: boolean;
}

export interface ResultadoEscritura {
  id?: number;
  errores: string[];
}

export const ACTOR_SISTEMA: Actor = { id: 0, username: "sistema" };

const RE_CI = /^\d{9,11}$/;

export function ahoraISO(): string {
  return new Date().toISOString();
}

export function hoyISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function isBcrypt(s: string): boolean {
  return s.length === 60 && (s.startsWith("$2a$") || s.startsWith("$2b$") || s.startsWith("$2y$"));
}

/** Modelos solo administradores plenos (equivalente a los modelos auth de Django). */
const MODELOS_SENSIBLES = new Set(["usuarios", "roles", "permisos"]);

// ── Servicio ────────────────────────────────────────────────────────────────

export class Servicio {
  readonly repo: Repo;
  private hooks = new Map<string, Hooks>();

  constructor(
    private em: SqlEntityManager,
    private reg: { get(key: string): Model; all(): Model[]; menuModelsPublico(): Model[] },
    /** resuelve clave de modelo → nombre de entidad MikroORM */
    nombres?: (key: string) => EntityName<object>,
    /** fachada BD para SQL puntual (auditoría, ping de salud) */
    private bd?: BD,
  ) {
    const resolver = nombres ?? ((key: string) => key as unknown as EntityName<object>);
    this.repo = new Repo(em, reg as never, resolver);
    this.instalarHooks();
  }

  registry() {
    return this.reg;
  }

  /** Modelo por clave (falla si no existe). */
  modelo(key: string): Model {
    return this.reg.get(key);
  }

  // ── Lecturas (delegan en el repositorio) ────────────────────────────────

  async listar(key: string, opts: ListOpts = {}): Promise<{ filas: Rec[]; total: number }> {
    const m = this.reg.get(key);
    return this.repo.listar(m, opts);
  }

  async obtener(key: string, id: number): Promise<Rec | null> {
    const m = this.reg.get(key);
    return this.repo.obtener(m, id);
  }

  async contar(key: string): Promise<number> {
    const m = this.reg.get(key);
    return this.repo.contar(m);
  }

  /** Busca el usuario por coincidencia EXACTA de username (hallazgo H-2:
   * el filtro genérico es LIKE %valor% y un login «ana» podía autenticar
   * como «joana») e incluye los campos writeOnly para bcrypt. */
  async usuarioPorLogin(username: string): Promise<Rec | null> {
    const m = this.reg.get("usuarios");
    const { filas } = await this.repo.listar(m, {
      exact: { username },
      conPrivados: true,
      pageSize: 2,
    });
    if (filas.length === 0) return null;
    const u = filas[0];
    if (typeof u["username"] === "string" && u["username"] !== username) return null;
    return u;
  }

  // ── Escrituras (crud.go) ────────────────────────────────────────────────

  /** Valida, aplica sellos/hooks y crea. */
  async crear(opc: Opc, key: string, data: Rec): Promise<ResultadoEscritura> {
    const m = this.reg.get(key);
    const errs = await this.validar(m, data);
    if (errs.length > 0) return { errores: errs };
    await this.aplicarSellos(m, null, data, true);
    const h = this.hooks.get(m.key);
    if (h?.beforeSave) await h.beforeSave({ svc: this, opc, m, isNew: true, old: null, data });
    const id = await this.repo.insertar(m, data);
    data["id"] = id;
    if (h?.afterSave) await h.afterSave({ svc: this, opc, m, isNew: true, old: null, data });
    await this.registrarCreacion(opc, m, id);
    return { id, errores: [] };
  }

  private async registrarCreacion(opc: Opc, m: Model, id: number): Promise<void> {
    const rec = await this.repo.obtener(m, id);
    if (!rec) return;
    await this.registrarAuditoria(opc, m, ACCION_ADICION, String(id), rec, "");
  }

  /** Valida el objeto completo (parche sobre el registro existente), aplica
   * sellos/hooks y persiste. Solo los campos presentes en data cambian.
   * El old se lee CON campos privados: los writeOnly ausentes (el hash
   * bcrypt) conservan su valor en la fusión — corrige un fallo del monolito
   * donde el sello last_login fallaba la validación en silencio. */
  async actualizar(opc: Opc, key: string, id: number, data: Rec): Promise<ResultadoEscritura> {
    const m = this.reg.get(key);
    const old = await this.repo.obtenerConPrivados(m, id);
    if (!old) throw new Error(`registro #${id} no existe`);
    // merge: los campos ausentes conservan el valor actual
    const merged: Rec = {};
    for (const f of m.fields) {
      if (f.name in data) merged[f.name] = data[f.name];
      else if (f.name in old) merged[f.name] = old[f.name];
    }
    delete merged["id"];
    const errs = await this.validar(m, merged);
    if (errs.length > 0) return { errores: errs };
    await this.aplicarSellos(m, old, merged, false);
    merged["id"] = id;
    const h = this.hooks.get(m.key);
    if (h?.beforeSave) await h.beforeSave({ svc: this, opc, m, isNew: false, old, data: merged });
    await this.repo.actualizar(m, id, merged);
    if (h?.afterSave) await h.afterSave({ svc: this, opc, m, isNew: false, old, data: merged });
    await this.registrarEdicion(opc, m, id, old, merged);
    return { errores: [] };
  }

  private async registrarEdicion(opc: Opc, m: Model, id: number, viejo: Rec, nuevo: Rec): Promise<void> {
    const cambiados = diffCampos(m, viejo, nuevo);
    if (cambiados.length === 0) return; // sin cambios reales: no ensucia el historial
    const rec = await this.repo.obtener(m, id);
    if (rec) {
      await this.registrarAuditoria(opc, m, ACCION_EDICION, String(id), rec, mensajeCambio(cambiados));
    }
  }

  /** Resuelve dependencias (PROTECT/CASCADE/SET_NULL, como Django) y elimina. */
  async eliminar(opc: Opc, key: string, id: number): Promise<Rec> {
    const m = this.reg.get(key);
    const old = await this.repo.obtener(m, id);
    if (!old) throw new Error(`registro #${id} no existe`);
    // dependencias de otros modelos hacia este
    for (const otro of this.reg.all()) {
      for (const f of otro.fields) {
        if (f.type !== "fk" || f.fkModel !== m.key) continue;
        const { filas: hijos } = await this.repo.listar(otro, {
          filters: { [f.name]: String(id) },
          pageSize: 100000,
        });
        if (hijos.length === 0) continue;
        switch (accionBorrado(f)) {
          case "PROTECT":
            throw new Error(
              `no se puede eliminar: ${hijos.length} registro(s) de «${otro.namePlural}» lo referencian (protegido)`,
            );
          case "CASCADE":
            for (const hijo of hijos) {
              await this.eliminar(opc, otro.key, Number(hijo["id"]));
            }
            break;
          case "SET_NULL":
            for (const hijo of hijos) {
              await this.actualizar(opc, otro.key, Number(hijo["id"]), { [f.name]: null });
            }
            break;
        }
      }
    }
    await this.repo.eliminar(m, id);
    const h = this.hooks.get(m.key);
    if (h?.afterDelete) await h.afterDelete({ svc: this, opc, m, isNew: false, old, data: old });
    await this.registrarAuditoria(opc, m, ACCION_ELIMINACION, String(id), old, "");
    return old;
  }

  // ── Validación (validar.go) ─────────────────────────────────────────────

  /** Valida el registro según metadatos + reglas cruzadas. */
  async validar(m: Model, data: Rec): Promise<string[]> {
    const errs: string[] = [];
    for (const f of m.fields) {
      if (f.autoNow || f.readOnly) continue;
      const presente = f.name in data;
      const v = data[f.name];
      const esVacio = !presente || v === null || v === undefined || (typeof v === "string" && v.trim() === "");
      if (esVacio) {
        if (f.required) errs.push(`${f.label}: este campo es obligatorio`);
        continue;
      }
      const { valor: _valor, error } = parseInput(f, v);
      if (error) {
        errs.push(`${f.label}: ${error}`);
        continue;
      }
      if (f.type === "text" && f.name === "ci") {
        const s = String(v);
        if (s !== "" && !RE_CI.test(s)) {
          errs.push(`${f.label}: debe tener entre 9 y 11 dígitos`);
        }
      }
    }
    // Regla cruzada de Usuario (Usuario.clean de Django): la circunscripción
    // debe pertenecer al consejo popular asignado.
    if (m.key === "usuarios") {
      const err = await this.validarCircunscripcionConsejo(data);
      if (err) errs.push(err);
    }
    return errs;
  }

  private async validarCircunscripcionConsejo(data: Rec): Promise<string | null> {
    const cpID = idDe(data["consejo_popular"]);
    const cirID = idDe(data["circunscripcion"]);
    if (!cpID || !cirID) return null;
    const cirModel = this.reg.get("circunscripciones");
    const cir = await this.repo.obtener(cirModel, cirID);
    if (!cir) return null;
    const cpDeCir = idDe(cir["consejo_popular"]);
    if (cpDeCir !== cpID) {
      return "la circunscripción debe pertenecer al consejo popular asignado";
    }
    return null;
  }

  // ── Sellos automáticos (sellos.go) ──────────────────────────────────────

  private async aplicarSellos(m: Model, _old: Rec | null, data: Rec, isNew: boolean): Promise<void> {
    const now = ahoraISO();
    for (const f of m.fields) {
      if (f.autoNow && isNew && (f.name === "creado_en" || f.name === "date_joined" || f.name === "fecha_creacion")) {
        data[f.name] = now;
      } else if (f.autoNow && !isNew && (f.name === "actualizado_en" || f.name === "fecha_modificacion")) {
        data[f.name] = now;
      } else if (f.type === "datetime" && f.name === "actualizado_en") {
        data[f.name] = now;
      }
      if (isNew && !f.autoNow && f.default !== undefined && f.default !== "") {
        if (data[f.name] === undefined || data[f.name] === null) {
          const { valor, error } = parseInput(f, f.default);
          if (!error) data[f.name] = valor;
        }
      }
    }
  }

  // ── Auditoría estilo Django LogEntry (auditoria.go) ─────────────────────

  /** Inserta la entrada de auditoría. Jamás interrumpe la operación. */
  private async registrarAuditoria(
    opc: Opc,
    m: Model,
    accion: string,
    objetoID: string,
    rec: Rec | null,
    mensaje: string,
  ): Promise<void> {
    if (m.key === "logentries" || opc.sinAuditoria) return;
    let logM: Model;
    try {
      logM = this.reg.get("logentries");
    } catch {
      return;
    }
    const actor = opc.actor?.username ? opc.actor : ACTOR_SISTEMA;
    let repr = rec ? etiqueta(rec, m) : "";
    if (repr.length > 300) repr = repr.slice(0, 300);
    const uid = actor.id > 0 ? actor.id : null;
    const data: Rec = {
      usuario: uid,
      usuario_nombre: actor.username,
      modelo: m.key,
      objeto_id: objetoID,
      objeto_repr: repr,
      accion,
      mensaje,
      creado_en: ahoraISO(),
    };
    try {
      await this.repo.insertar(logM, data);
    } catch {
      // la auditoría nunca rompe la operación de negocio
    }
  }

  // ── Permisos por rol (permisos.go) ──────────────────────────────────────

  /** Permisos efectivos del usuario sobre el modelo. */
  async permisoPara(u: Rec | null, key: string): Promise<Permiso> {
    const cero: Permiso = { ver: false, crear: false, editar: false, eliminar: false };
    if (!u) return cero;
    const lectura = this.esSoloLectura(key);
    const pleno: Permiso = { ver: true, crear: !lectura, editar: !lectura, eliminar: !lectura };
    if (u["is_superuser"] === true) return pleno;
    const rol = typeof u["rol"] === "string" ? u["rol"] : "";
    if (rol === "ADMIN" || rol === "Administrador") return pleno;
    if (key === "logentries") return { ver: true, crear: false, editar: false, eliminar: false };
    // roles marcados es_superusuario actúan como administradores plenos
    if (await this.rolSuper(rol)) return pleno;
    if (MODELOS_SENSIBLES.has(key)) return cero;
    const p: Permiso = { ver: true, crear: false, editar: false, eliminar: false };
    const rolID = await this.rolIDPorNombre(rol);
    if (rolID === 0) return p;
    const permM = this.reg.get("permisos");
    const { filas } = await this.repo.listar(permM, {
      filters: { rol: String(rolID), modelo: key },
      pageSize: 1,
    });
    if (filas.length === 0) return p;
    const f = filas[0];
    p.ver = f["puede_ver"] === true;
    p.crear = f["puede_crear"] === true;
    p.editar = f["puede_editar"] === true;
    p.eliminar = f["puede_eliminar"] === true;
    return p;
  }

  private esSoloLectura(key: string): boolean {
    try {
      return this.reg.get(key).soloLectura;
    } catch {
      return false;
    }
  }

  private async buscarRol(nombre: string): Promise<Rec | null> {
    if (!nombre) return null;
    const rolesM = this.reg.get("roles");
    const { filas } = await this.repo.listar(rolesM, { filters: { nombre }, pageSize: 1 });
    return filas.length > 0 ? filas[0] : null;
  }

  private async rolSuper(nombre: string): Promise<boolean> {
    const r = await this.buscarRol(nombre);
    return r?.["es_superusuario"] === true;
  }

  private async rolIDPorNombre(nombre: string): Promise<number> {
    const r = await this.buscarRol(nombre);
    return r ? Number(r["id"]) : 0;
  }

  /** Permisos efectivos sobre TODOS los modelos en una sola pasada
   * (hallazgo H-3 del cliente Android). */
  async matrizPermisos(u: Rec | null): Promise<Record<string, Permiso>> {
    const matriz: Record<string, Permiso> = {};
    if (!u) return matriz;
    const superUsuario = u["is_superuser"] === true;
    const rol = typeof u["rol"] === "string" ? u["rol"] : "";
    let admin = superUsuario || rol === "ADMIN" || rol === "Administrador";
    if (!admin && (await this.rolSuper(rol))) admin = true;

    // filas de permisos del rol (una sola consulta)
    const porModelo = new Map<string, Rec>();
    const rolID = await this.rolIDPorNombre(rol);
    if (rolID !== 0) {
      const permM = this.reg.get("permisos");
      const { filas } = await this.repo.listar(permM, { filters: { rol: String(rolID) }, pageSize: 1000 });
      for (const f of filas) {
        if (typeof f["modelo"] === "string") porModelo.set(f["modelo"], f);
      }
    }

    for (const m of this.reg.all()) {
      const lectura = m.soloLectura;
      if (admin) {
        matriz[m.key] = { ver: true, crear: !lectura, editar: !lectura, eliminar: !lectura };
      } else if (m.key === "logentries") {
        matriz[m.key] = { ver: true, crear: false, editar: false, eliminar: false };
      } else if (MODELOS_SENSIBLES.has(m.key)) {
        matriz[m.key] = { ver: false, crear: false, editar: false, eliminar: false };
      } else {
        const p: Permiso = { ver: true, crear: false, editar: false, eliminar: false };
        const f = porModelo.get(m.key);
        if (f) {
          p.ver = f["puede_ver"] === true;
          p.crear = f["puede_crear"] === true;
          p.editar = f["puede_editar"] === true;
          p.eliminar = f["puede_eliminar"] === true;
        }
        matriz[m.key] = p;
      }
    }
    return matriz;
  }

  // ── Hooks de negocio (hooks.go) ─────────────────────────────────────────

  private instalarHooks(): void {
    // Usuario: hash bcrypt + fecha de alta
    this.hooks.set("usuarios", {
      beforeSave: async ({ isNew, old, data }) => {
        const pw = data["password"];
        if (typeof pw === "string" && pw !== "") {
          data["password"] = isBcrypt(pw) ? pw : await bcrypt.hash(pw, 10);
        } else if (isNew) {
          throw new Error("el usuario necesita una contraseña");
        } else if (old) {
          data["password"] = old["password"]; // conserva la anterior
        }
        if (isNew && data["date_joined"] === undefined) {
          data["date_joined"] = ahoraISO();
        }
      },
    });

    // Prestación: clasifica el tipo desde el código original
    this.hooks.set("prestaciones", {
      beforeSave: async ({ data }) => {
        const raw = data["prestacion_raw"];
        if (typeof raw === "string" && raw !== "") {
          const tipo = typeof data["tipo"] === "string" ? data["tipo"] : "";
          if (tipo === "" || tipo === "OTRO") data["tipo"] = clasificarTipo(raw);
        }
      },
    });

    // Atendido SAF: clasifica la situación desde el texto original
    this.hooks.set("atendidos_saf", {
      beforeSave: async ({ data }) => {
        const raw = data["situacion_raw"];
        if (typeof raw === "string" && raw !== "") {
          const sit = typeof data["situacion"] === "string" ? data["situacion"] : "";
          if (sit === "" || sit === "OTRO") data["situacion"] = clasificarSituacion(raw);
        }
      },
    });

    // Situación SAF: sella cerrada_en según el estado
    this.hooks.set("situaciones_saf", {
      beforeSave: async ({ data }) => {
        const estado = typeof data["estado"] === "string" ? data["estado"] : "";
        if (estado === "RESUELTA") {
          if (data["cerrada_en"] == null) data["cerrada_en"] = ahoraISO();
        } else {
          data["cerrada_en"] = null;
        }
      },
    });

    // Asignación de módulo: fecha de entrega + eventos de historial
    this.hooks.set("asignaciones_modulo", {
      beforeSave: async ({ data }) => {
        const entregado = data["entregado"] === true;
        if (entregado) {
          const fe = data["fecha_entrega"];
          if (fe === undefined || fe === null || fe === "") data["fecha_entrega"] = hoyISO();
        } else {
          data["fecha_entrega"] = null;
        }
      },
      afterSave: async ({ svc, opc, isNew, old, data }) => {
        if (isNew) {
          await svc.crear(opc, "eventos_entrega_modulo", {
            asignacion: data["id"],
            estado: "REGISTRO",
            notas: "Asignación registrada en el sistema.",
          }).catch(() => undefined);
          return;
        }
        if (!old) return;
        const antes = old["entregado"] === true;
        const ahora = data["entregado"] === true;
        if (antes !== ahora) {
          const [estado, notas] = ahora
            ? ["ENTREGADO", "Entrega confirmada."]
            : ["PENDIENTE", "Entrega desmarcada; la familia vuelve a quedar pendiente."];
          await svc.crear(opc, "eventos_entrega_modulo", {
            asignacion: data["id"],
            estado,
            notas,
          }).catch(() => undefined);
        }
      },
    });

    // Movimiento de inventario: aplica/revierte existencias
    this.hooks.set("movimientos_inventario", {
      afterSave: async ({ svc, opc, isNew, data }) => {
        if (isNew) await aplicarStock(svc, opc, data, 1);
      },
      afterDelete: async ({ svc, opc, old }) => {
        if (!old) return;
        await aplicarStock(svc, opc, old, -1);
      },
    });

    // Tutoriales: slugs automáticos
    this.hooks.set("tutoriales_categorias", { beforeSave: slugHook("nombre") });
    this.hooks.set("tutoriales_temas", {
      beforeSave: async ({ data, isNew }) => {
        slugAplicar("titulo", data, isNew);
        if (isNew && data["fecha_creacion"] === undefined) data["fecha_creacion"] = ahoraISO();
      },
    });
    this.hooks.set("tutoriales_glosario", { beforeSave: slugHook("termino") });
  }
}

function slugHook(campoFuente: string) {
  return async ({ data, isNew }: HookCtx): Promise<void> => {
    slugAplicar(campoFuente, data, isNew);
  };
}

function slugAplicar(campoFuente: string, data: Rec, isNew: boolean): void {
  const slug = data["slug"];
  if (slug === undefined || slug === null || slug === "" || isNew) {
    const src = data[campoFuente];
    if (typeof src === "string" && src !== "") data["slug"] = slugify(src);
  }
}

/** Suma (signo +1) o revierte (signo -1) el efecto del movimiento sobre la
 * existencia del artículo (equivalente a aplicar()/revertir() de Django). */
async function aplicarStock(svc: Servicio, opc: Opc, mov: Rec, signo: number): Promise<void> {
  const itemID = idDe(mov["item"]);
  if (!itemID) return;
  const item = await svc.obtener("items_inventario", itemID);
  if (!item) throw new Error(`artículo #${itemID} no existe`);
  const cant = idDe(mov["cantidad"]) ?? 0;
  const tipo = typeof mov["tipo"] === "string" ? mov["tipo"] : "";
  let actual = idDe(item["cantidad"]) ?? 0;
  switch (tipo) {
    case "ENTRADA":
      actual += signo * cant;
      if (actual < 0) actual = 0;
      break;
    case "SALIDA":
      actual -= signo * cant;
      if (actual < 0) actual = 0;
      break;
    case "AJUSTE":
      if (signo > 0) actual = cant;
      break;
  }
  try {
    await svc.actualizar(opc, "items_inventario", itemID, { cantidad: actual });
  } catch {
    throw new Error("no se pudo actualizar la existencia");
  }
}

// ── Diff de campos para el historial (auditoria.go) ─────────────────────────

function diffCampos(m: Model, viejo: Rec, nuevo: Rec): string[] {
  const cambiados: string[] = [];
  for (const f of m.fields) {
    if (f.autoNow || f.readOnly) continue;
    const enNuevo = f.name in nuevo;
    const enViejo = f.name in viejo;
    if (!enNuevo && !enViejo) continue;
    if (equivalente(viejo[f.name], nuevo[f.name])) continue;
    cambiados.push(f.label);
  }
  cambiados.sort();
  return cambiados;
}

function equivalente(a: unknown, b: unknown): boolean {
  if (a === undefined || a === null) return b === undefined || b === null;
  if (b === undefined || b === null) return false;
  const an = aNum(a);
  const bn = aNum(b);
  if (an !== null && bn !== null) return an === bn;
  return String(a) === String(b);
}

function aNum(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "boolean") return v ? 1 : 0;
  return null;
}

function mensajeCambio(cambiados: string[]): string {
  if (cambiados.length === 0) return "";
  if (cambiados.length === 1) return `Se cambió ${cambiados[0]}.`;
  return `Se cambiaron: ${cambiados.join(", ")}.`;
}

// Utilidad exportada: campo de un modelo por nombre (atajo para servicios).
export function campoDeModelo(m: Model, name: string) {
  return campoDe(m, name);
}
