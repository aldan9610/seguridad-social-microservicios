// arranque.ts — fábrica del servicio api: abre el nucleo sobre MikroORM
// (SQLite local o Turso), prepara registro/servicio/auth y monta la app Hono.
// Las migraciones y las semillas se aplican solo cuando se pide explícitamente
// (CLI o desarrollo local); en Vercel el esquema se gestiona con
// `bun run main.ts migrar`.

import { mkdir } from "node:fs/promises";
import {
  abrirNucleo, GestorAuth, sembrar,
  type BD, type Registro, type Servicio,
} from "@seguridad-social/nucleo";
import { nuevaApp, type Depos } from "./app.js";

export interface OpcionesArranque {
  migrarAlArrancar?: boolean;
  sembrarAlArrancar?: boolean;
}

type Env = Record<string, string | undefined>;

function urlBD(env: Env): string {
  return (env.DATABASE_URL ?? "data/api.db").trim();
}

function secretos(env: Env): { jwtSecret: string; sessionSecret: string } {
  const jwt = env.JWT_SECRET;
  const ses = env.SESSION_SECRET;
  const produccion = env.VERCEL === "1" || env.NODE_ENV === "production";
  if (produccion && (!jwt || !ses)) {
    throw new Error("faltan JWT_SECRET y SESSION_SECRET en producción");
  }
  return {
    jwtSecret: jwt ?? "dev-jwt-secret-no-usar-en-produccion-0123456789abcdef",
    sessionSecret: ses ?? "dev-session-secret-no-usar-en-produccion-0123456789abcdef",
  };
}

/** Abre el nucleo (MikroORM + registro + servicio) sin tocar el esquema. */
export async function abrirDatos(env: Env = process.env): Promise<{
  bd: BD;
  reg: Registro;
  svc: Servicio;
}> {
  const url = urlBD(env);
  // crea la carpeta del archivo local (ej. data/api.db)
  if (!/^(libsql|https?|wss?|ws):/i.test(url) && url !== ":memory:") {
    const ruta = url.replace(/^file:/, "");
    const dir = ruta.replace(/\/[^/]*$/, "");
    if (dir && dir !== ruta) await mkdir(dir, { recursive: true });
  }
  const n = await abrirNucleo({ url, authToken: env.DATABASE_AUTH_TOKEN });
  return { bd: n.bd, reg: n.reg, svc: n.svc };
}

function configSemillas(env: Env) {
  return {
    adminUsuario: env.ADMIN_USUARIO ?? "admin",
    adminClave: env.ADMIN_CLAVE ?? "admin",
  };
}

/** Prepara todo el servicio y devuelve la app lista para Bun.serve. */
export async function prepararApi(opciones: OpcionesArranque = {}): Promise<{
  app: ReturnType<typeof nuevaApp>;
  d: Depos;
  bd: BD;
}> {
  const env: Env = process.env;
  let { bd, reg, svc } = await abrirDatos(env);
  if (opciones.migrarAlArrancar) {
    // reabre con migración del SchemaGenerator del ORM
    const n = await abrirNucleo({ url: urlBD(env), authToken: env.DATABASE_AUTH_TOKEN, migrar: true });
    bd = n.bd;
    reg = n.reg;
    svc = n.svc;
  }
  if (opciones.sembrarAlArrancar) await sembrar(svc, configSemillas(env));
  const sec = secretos(env);
  const auth = new GestorAuth(svc, {
    jwtSecret: sec.jwtSecret,
    sessionSecret: sec.sessionSecret,
    jwtTTLHoras: Number(env.JWT_TTL_HORAS ?? 0) || undefined,
    refreshTTLDias: Number(env.REFRESH_TTL_DIAS ?? 0) || undefined,
  });
  const d: Depos = { svc, auth, bd, sistema: "seguridad-social-microservicios" };
  return { app: nuevaApp(d), d, bd };
}
