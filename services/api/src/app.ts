// app.ts — app Hono del API REST: CRUD genérico de los 23 modelos con JWT y
// matriz de permisos, metadatos, export/import Excel y documentación
// (port de internal/api: api.go, rutas_crud.go, rutas_auth.go,
// rutas_metadata.go, rutas_excel.go).

import { Hono } from "hono";
import type { Context } from "hono";
import {
  parseFechaHora,
  type BD,
  type ListOpts,
  type Rec,
  type Servicio,
} from "@seguridad-social/nucleo";
import type { GestorAuth } from "@seguridad-social/nucleo";
import { exportarExcel, importarExcel, type ResultadoImport } from "./excelio.js";
import { docsHTML, openapiJSON } from "./openapi.js";

/** Dependencias del servidor API. */
export interface Depos {
  svc: Servicio;
  auth: GestorAuth;
  bd: BD;
  sistema: string;
}

type Entorno = { Variables: { usuario: Rec } };
type Ctx = Context<Entorno, string>;

// ── Control de concurrencia optimista (hallazgo H-6 del cliente Android) ────
// El ETag se deriva del sello actualizado_en: sin columna de versión extra,
// If-Match detecta el last-write-wins.

function etagDe(rec: Rec | null): string {
  if (!rec) return "";
  const v = rec["actualizado_en"];
  if (v === undefined || v === null) return "";
  const s = String(v);
  let h = 2166136261; // FNV-1a 32 bits
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `"${h.toString(16)}"`;
}

function coincideIfMatch(c: Ctx, etagActual: string): boolean {
  const pedida = c.req.header("If-Match") ?? "";
  if (pedida === "" || pedida === "*") return true;
  return pedida === etagActual;
}

function denegado(c: Ctx, que: string): Response {
  return c.json({ error: `permiso denegado: ${que}` }, 403);
}

function esSoloLectura(d: Depos, key: string): boolean {
  try {
    return d.svc.modelo(key).soloLectura;
  } catch {
    return false;
  }
}

function actorDe(u: Rec) {
  return { id: Number(u["id"] ?? 0), username: String(u["username"] ?? "api") };
}

/** Traduce querystring a ListOpts (port de optsFromQuery). */
function optsDeQuery(c: Ctx): ListOpts {
  const page = Number(c.req.query("page") ?? "1") || 1;
  const size = Number(c.req.query("page_size") ?? "50") || 50;
  const opts: ListOpts = { search: c.req.query("q") ?? "", page, pageSize: size };
  const ord = c.req.query("order") ?? "";
  if (ord !== "") opts.order = ord.split(",");
  const desde = c.req.query("actualizado_desde") ?? "";
  if (desde !== "") {
    const iso = parseFechaHora(desde);
    if (iso) opts.actualizadoDesde = iso;
  }
  const reservadas = new Set(["q", "page", "page_size", "order", "actualizado_desde"]);
  const filters: Record<string, string> = {};
  for (const [k, vals] of Object.entries(c.req.queries())) {
    if (reservadas.has(k)) continue;
    const v = vals[0];
    if (v !== undefined) filters[k] = v;
  }
  opts.filters = filters;
  return opts;
}

/** Representación del usuario para login y /auth/me (incluye el ámbito
 * territorial que el cliente Android usa para su filtro de conveniencia). */
function usuarioJSON(u: Rec): Rec {
  const salida: Rec = {
    id: u["id"],
    username: u["username"],
    nombre: `${u["first_name"] ?? ""} ${u["last_name"] ?? ""}`.trim(),
    rol: u["rol"],
  };
  if (u["consejo_popular"] !== undefined && u["consejo_popular"] !== null) {
    salida["consejo_popular"] = u["consejo_popular"];
    const l = u["consejo_popular_label"];
    if (typeof l === "string" && l !== "") salida["consejo_popular_nombre"] = l;
  }
  if (u["circunscripcion"] !== undefined && u["circunscripcion"] !== null) {
    salida["circunscripcion"] = u["circunscripcion"];
    const l = u["circunscripcion_label"];
    if (typeof l === "string" && l !== "") salida["circunscripcion_nombre"] = l;
  }
  return salida;
}

async function matrizJSON(d: Depos, u: Rec): Promise<Rec> {
  const matriz = await d.svc.matrizPermisos(u);
  const permisos: Rec = {};
  for (const [modelo, p] of Object.entries(matriz)) {
    permisos[modelo] = { ver: p.ver, crear: p.crear, editar: p.editar, eliminar: p.eliminar };
  }
  return { rol: u["rol"] ?? "", es_superusuario: u["is_superuser"] === true, permisos };
}

/** Monta todas las rutas del API. */
export function nuevaApp(d: Depos): Hono<Entorno> {
  const app = new Hono<Entorno>();

  // ── documentación (pública, fuera de /api/v1) ──────────────────────────
  app.get("/docs", (c) => c.html(docsHTML(d)));
  app.get("/openapi.json", (c) => c.json(openapiJSON(d) as never));

  const v1 = new Hono<Entorno>();

  // ── públicos ────────────────────────────────────────────────────────────
  v1.get("/health", (c) =>
    c.json({ status: "ok", sistema: d.sistema, motor_bd: d.bd.motor }),
  );

  v1.post("/auth/login", async (c) => {
    let cuerpo: Rec;
    try {
      cuerpo = await c.req.json<Rec>();
    } catch {
      return c.json({ error: "cuerpo inválido" }, 400);
    }
    try {
      const u = await d.auth.autenticar(String(cuerpo["usuario"] ?? ""), String(cuerpo["password"] ?? ""));
      const tokens: Rec = {
        token: await d.auth.emitirJWT(u),
        refresh_token: await d.auth.emitirRefreshJWT(u),
        usuario: usuarioJSON(u),
      };
      return c.json(tokens);
    } catch {
      return c.json({ error: "credenciales inválidas" }, 401);
    }
  });

  v1.post("/auth/refresh", async (c) => {
    let cuerpo: Rec;
    try {
      cuerpo = await c.req.json<Rec>();
    } catch {
      return c.json({ error: "cuerpo inválido" }, 400);
    }
    const refresco = cuerpo["refresh_token"];
    if (typeof refresco !== "string" || refresco === "") {
      return c.json({ error: "falta refresh_token" }, 400);
    }
    try {
      const u = await d.auth.usuarioDeRefresh(refresco);
      return c.json({
        token: await d.auth.emitirJWT(u),
        refresh_token: await d.auth.emitirRefreshJWT(u),
      });
    } catch {
      return c.json({ error: "token de refresco inválido o expirado" }, 401);
    }
  });

  // ── protegidos por JWT ──────────────────────────────────────────────────
  const rest = new Hono<Entorno>();
  rest.use("*", async (c, next) => {
    const h = c.req.header("Authorization") ?? "";
    if (!h.startsWith("Bearer ")) {
      return c.json({ error: "falta el token Bearer" }, 401);
    }
    try {
      const u = await d.auth.usuarioDeJWT(h.slice(7));
      c.set("usuario", u);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "token inválido" }, 401);
    }
    await next();
  });

  rest.get("/auth/me", async (c) => {
    const u = c.get("usuario");
    return c.json({
      usuario: usuarioJSON(u),
      ...(await matrizJSON(d, u)),
    });
  });

  rest.get("/auth/permisos", async (c) => {
    return c.json(await matrizJSON(d, c.get("usuario")));
  });

  // catálogo de modelos: metadatos para generar clientes tipados
  rest.get("/modelos", (c) => {
    const out: Rec[] = [];
    for (const mod of d.svc.registry().all()) {
      const campos: Rec[] = mod.fields.map((f) => {
        const campo: Rec = {
          nombre: f.name,
          etiqueta: f.label,
          tipo: f.type,
          obligatorio: f.required,
        };
        if (f.type === "choice") {
          campo["opciones"] = f.choices.map((ch) => ({ valor: ch.value, etiqueta: ch.label }));
        }
        if (f.type === "fk") campo["modelo"] = f.fkModel;
        return campo;
      });
      out.push({
        clave: mod.key,
        app: mod.app,
        nombre: mod.name,
        plural: mod.namePlural,
        tabla: mod.table,
        solo_lectura: mod.soloLectura,
        campos,
      });
    }
    return c.json(out);
  });

  // Excel: export/import por modelo
  rest.get("/:recurso/exportar.xlsx", async (c) => {
    const key = c.req.param("recurso") ?? "";
    if (!key) return c.json({ error: "recurso inválido" }, 400);
    const perm = await d.svc.permisoPara(c.get("usuario"), key);
    if (!perm.ver) return denegado(c, `consultar ${key}`);
    try {
      const { buffer, nombre } = await exportarExcel(d.svc, key);
      return new Response(buffer, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${nombre}"`,
        },
      });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "error de exportación" }, 400);
    }
  });

  rest.post("/:recurso/importar.xlsx", async (c) => {
    const key = c.req.param("recurso") ?? "";
    if (!key) return c.json({ error: "recurso inválido" }, 400);
    const perm = await d.svc.permisoPara(c.get("usuario"), key);
    if (!perm.crear || !perm.editar) return denegado(c, `importar ${key}`);
    let archivo: File | undefined;
    try {
      const cuerpo = await c.req.parseBody();
      const f = cuerpo["archivo"];
      if (f instanceof File) archivo = f;
    } catch {
      archivo = undefined;
    }
    if (!archivo) {
      return c.json({ error: "indique el campo multipart 'archivo'" }, 400);
    }
    try {
      const opc = { actor: actorDe(c.get("usuario")) };
      const datos = await archivo.arrayBuffer();
      const res: ResultadoImport = await importarExcel(d.svc, opc, key, datos);
      return c.json(res);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "error de importación" }, 400);
    }
  });

  // ── CRUD genérico ───────────────────────────────────────────────────────
  rest.get("/:recurso", async (c) => {
    const key = c.req.param("recurso") ?? "";
    if (!key) return c.json({ error: "recurso inválido" }, 400);
    const perm = await d.svc.permisoPara(c.get("usuario"), key);
    if (!perm.ver) return denegado(c, `consultar ${key}`);
    try {
      const { filas, total } = await d.svc.listar(key, optsDeQuery(c));
      return c.json({
        total,
        pagina: Number(c.req.query("page") ?? "1") || 1,
        por_pagina: Number(c.req.query("page_size") ?? "50") || 50,
        resultados: filas,
      });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "error" }, 400);
    }
  });

  rest.post("/:recurso", async (c) => {
    const key = c.req.param("recurso") ?? "";
    if (!key) return c.json({ error: "recurso inválido" }, 400);
    if (esSoloLectura(d, key)) {
      return c.json({ error: "modelo de solo lectura: los registros los escribe el sistema" }, 405);
    }
    let data: Rec;
    try {
      data = await c.req.json<Rec>();
    } catch {
      return c.json({ error: "JSON inválido" }, 400);
    }
    delete data["id"];
    const perm = await d.svc.permisoPara(c.get("usuario"), key);
    if (!perm.crear) return denegado(c, `crear en ${key}`);
    const opc = { actor: actorDe(c.get("usuario")) };
    try {
      const { id, errores } = await d.svc.crear(opc, key, data);
      if (errores.length > 0) return c.json({ errores }, 422);
      const rec = await d.svc.obtener(key, id!);
      const etag = etagDe(rec);
      if (etag) c.header("ETag", etag);
      return c.json(rec, 201);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "error" }, 400);
    }
  });

  rest.get("/:recurso/:id", async (c) => {
    const key = c.req.param("recurso");
    const id = Number(c.req.param("id") ?? "");
    if (!Number.isFinite(id) || id <= 0) return c.json({ error: "id inválido" }, 400);
    const perm = await d.svc.permisoPara(c.get("usuario"), key);
    if (!perm.ver) return denegado(c, `consultar ${key}`);
    try {
      const rec = await d.svc.obtener(key, id);
      if (!rec) return c.json({ error: "registro no encontrado" }, 404);
      const etag = etagDe(rec);
      if (etag) {
        c.header("ETag", etag);
        if ((c.req.header("If-None-Match") ?? "") === etag) return c.body(null, 304);
      }
      return c.json(rec);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "error" }, 400);
    }
  });

  const actualizar = async (c: Ctx): Promise<Response> => {
    const key = c.req.param("recurso") ?? "";
    if (!key) return c.json({ error: "recurso inválido" }, 400);
    if (esSoloLectura(d, key)) {
      return c.json({ error: "modelo de solo lectura: los registros los escribe el sistema" }, 405);
    }
    let data: Rec;
    try {
      data = await c.req.json<Rec>();
    } catch {
      return c.json({ error: "JSON inválido" }, 400);
    }
    delete data["id"];
    const id = Number(c.req.param("id") ?? "");
    if (!Number.isFinite(id) || id <= 0) return c.json({ error: "id inválido" }, 400);
    const perm = await d.svc.permisoPara(c.get("usuario"), key);
    if (!perm.editar) return denegado(c, `modificar ${key}`);
    try {
      const old = await d.svc.obtener(key, id);
      if (!old) return c.json({ error: "registro no encontrado" }, 404);
      const etagActual = etagDe(old);
      if (!coincideIfMatch(c, etagActual)) {
        return c.json(
          {
            error: "conflicto de versión: el registro cambió en el servidor; recárguelo y reaplique sus cambios (If-Match)",
            etag_actual: etagActual,
          },
          412,
        );
      }
      const opc = { actor: actorDe(c.get("usuario")) };
      const { errores } = await d.svc.actualizar(opc, key, id, data);
      if (errores.length > 0) return c.json({ errores }, 422);
      const rec = await d.svc.obtener(key, id);
      const etag = etagDe(rec);
      if (etag) c.header("ETag", etag);
      return c.json(rec);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "error" }, 400);
    }
  };
  rest.put("/:recurso/:id", actualizar);
  rest.patch("/:recurso/:id", actualizar);

  rest.delete("/:recurso/:id", async (c) => {
    const key = c.req.param("recurso") ?? "";
    if (!key) return c.json({ error: "recurso inválido" }, 400);
    if (esSoloLectura(d, key)) {
      return c.json({ error: "modelo de solo lectura: los registros los escribe el sistema" }, 405);
    }
    const id = Number(c.req.param("id") ?? "");
    if (!Number.isFinite(id) || id <= 0) return c.json({ error: "id inválido" }, 400);
    const perm = await d.svc.permisoPara(c.get("usuario"), key);
    if (!perm.eliminar) return denegado(c, `eliminar ${key}`);
    try {
      const old = await d.svc.obtener(key, id);
      if (!old) return c.json({ error: "registro no encontrado" }, 404);
      const etagActual = etagDe(old);
      if (!coincideIfMatch(c, etagActual)) {
        return c.json(
          {
            error: "conflicto de versión: el registro cambió en el servidor; recárguelo y reaplique sus cambios (If-Match)",
            etag_actual: etagActual,
          },
          412,
        );
      }
      const opc = { actor: actorDe(c.get("usuario")) };
      await d.svc.eliminar(opc, key, id);
      return c.json({ eliminado: true, id });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "error" }, 400);
    }
  });

  app.route("/api/v1", v1);
  app.route("/api/v1", rest);
  return app;
}
