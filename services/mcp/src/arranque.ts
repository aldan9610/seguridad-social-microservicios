// arranque.ts — fábrica del servicio mcp: abre el nucleo sobre MikroORM,
// prepara el servicio y monta la app MCP con su token de agente.

import {
  abrirNucleo, sembrar,
  type BD, type Registro, type Servicio,
} from "@seguridad-social/nucleo";
import { nuevaAppMcp, VERSION } from "./app.js";
import type { DeposMcp } from "./herramientas.js";

export interface OpcionesArranque {
  migrarAlArrancar?: boolean;
  sembrarAlArrancar?: boolean;
}

type Env = Record<string, string | undefined>;

function urlBD(env: Env): string {
  return (env.DATABASE_URL ?? "data/mcp.db").trim();
}

function secretos(env: Env): { mcpToken: string } {
  const t = env.MCPTOKEN;
  const produccion = env.VERCEL === "1" || env.NODE_ENV === "production";
  if (produccion && !t) throw new Error("falta MCPTOKEN en producción");
  return { mcpToken: t ?? "dev-mcp-token" };
}

/** Abre el nucleo (MikroORM + registro + servicio) sin tocar el esquema. */
export async function abrirDatos(env: Env = process.env): Promise<{
  bd: BD;
  reg: Registro;
  svc: Servicio;
}> {
  const url = urlBD(env);
  if (!/^(libsql|https?|wss?|ws):/i.test(url) && url !== ":memory:") {
    const ruta = url.replace(/^file:/, "");
    const dir = ruta.replace(/\/[^/]*$/, "");
    if (dir && dir !== ruta) {
      const { mkdir } = await import("node:fs/promises");
      await mkdir(dir, { recursive: true });
    }
  }
  const n = await abrirNucleo({ url, authToken: env.DATABASE_AUTH_TOKEN });
  return { bd: n.bd, reg: n.reg, svc: n.svc };
}

/** Prepara todo el servicio y devuelve la app lista para Bun.serve. */
export async function prepararMcp(opciones: OpcionesArranque = {}): Promise<{
  app: ReturnType<typeof nuevaAppMcp>;
  d: DeposMcp;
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
  if (opciones.sembrarAlArrancar) {
    await sembrar(svc, {
      adminUsuario: env.ADMIN_USUARIO ?? "admin",
      adminClave: env.ADMIN_CLAVE ?? "admin",
    });
  }
  const d: DeposMcp = {
    svc,
    bd,
    rolAgente: env.MCP_ROL ?? "AGENTE_IA",
    usuarioAgente: env.MCP_USUARIO ?? "agente-ia",
    version: VERSION,
    mcpToken: secretos(env).mcpToken,
  };
  return { app: nuevaAppMcp(d), d, bd };
}
