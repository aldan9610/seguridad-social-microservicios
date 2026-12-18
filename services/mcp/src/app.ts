// app.ts — servidor MCP sobre HTTP Streamable (JSON-RPC 2.0) sin estado:
// POST /mcp acepta mensajes JSON-RPC y responde application/json (permitido
// por la spec para servidores sin estado); las notificaciones devuelven 202.
// Autenticación Bearer con token compartido (port de internal/mcpserver).

import { Hono } from "hono";
import type { Opc, Rec } from "@seguridad-social/nucleo";
import { HERRAMIENTAS, type DeposMcp } from "./herramientas.js";

const PROTOCOLO = "2025-03-26";
const VERSION = "1.0.0";

interface MensajeJsonRpc {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Rec;
}

type Respuesta = Record<string, unknown>;

function respuestaOK(id: unknown, result: unknown): Respuesta {
  return { jsonrpc: "2.0", id, result };
}

function respuestaError(id: unknown, code: number, message: string): Respuesta {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function autorizado(c: { req: { header(n: string): string | undefined; query(n: string): string | undefined } }, tokenValido: string): boolean {
  if (!tokenValido) return false;
  const h = c.req.header("Authorization") ?? "";
  const bearer = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  const query = c.req.query("token") ?? "";
  const token = bearer !== "" ? bearer : query;
  return token !== "" && token === tokenValido;
}

/** Maneja un mensaje JSON-RPC; null = notificación (sin respuesta). */
async function manejar(d: DeposMcp, msg: MensajeJsonRpc): Promise<Respuesta | null> {
  const id = msg?.id ?? null;
  const method = msg?.method;
  if (!method || typeof method !== "string") {
    return respuestaError(id, -32600, "solicitud inválida");
  }
  if (method.startsWith("notifications/")) return null;

  switch (method) {
    case "initialize":
      return respuestaOK(id, {
        protocolVersion: PROTOCOLO,
        capabilities: { tools: {} },
        serverInfo: { name: "seguridad-social-mcp", version: d.version },
        instructions:
          "Servidor MCP del sistema de Seguridad Social del municipio Puerto Padre. " +
          "Comience con listar_modelos y esquema_modelo; toda operación pasa por la " +
          "misma validación y permisos que la API REST, y queda en el historial de cambios.",
      });
    case "ping":
      return respuestaOK(id, {});
    case "tools/list":
      return respuestaOK(id, {
        tools: HERRAMIENTAS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      });
    case "tools/call": {
      const p = (msg.params ?? {}) as Rec;
      const nombre = typeof p["name"] === "string" ? p["name"] : "";
      const args =
        p["arguments"] && typeof p["arguments"] === "object" && !Array.isArray(p["arguments"])
          ? (p["arguments"] as Rec)
          : {};
      const h = HERRAMIENTAS.find((x) => x.name === nombre);
      if (!h) {
        return respuestaOK(id, {
          content: [{ type: "text", text: `herramienta desconocida «${nombre}»` }],
          isError: true,
        });
      }
      // actor del agente para la auditoría LogEntry (ctxAgente)
      const opc: Opc = { actor: { id: 0, username: d.usuarioAgente } };
      try {
        const res = await h.ejecutar(d, opc, args);
        if (res.ok) {
          return respuestaOK(id, {
            content: [{ type: "text", text: JSON.stringify(res.datos, null, 2) }],
          });
        }
        return respuestaOK(id, {
          content: [{ type: "text", text: res.error }],
          isError: true,
        });
      } catch (e) {
        return respuestaOK(id, {
          content: [{ type: "text", text: `error interno: ${e instanceof Error ? e.message : String(e)}` }],
          isError: true,
        });
      }
    }
    default:
      return respuestaError(id, -32601, `método no soportado: ${method}`);
  }
}

/** Monta el servidor MCP. */
export function nuevaAppMcp(d: DeposMcp): Hono {
  const app = new Hono();

  app.get("/", (c) =>
    c.json({
      servidor: "seguridad-social-mcp",
      version: d.version,
      endpoint: "/mcp",
      transporte: "Streamable HTTP (JSON-RPC 2.0, sin estado)",
      autenticacion: "Authorization: Bearer <mcp_token> (o ?token=)",
      rol_agentes: d.rolAgente,
      herramientas: HERRAMIENTAS.map((h) => h.name),
    }),
  );

  app.get("/health", (c) => c.json({ status: "ok", servidor: "seguridad-social-mcp" }));

  app.get("/mcp", (c) =>
    c.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32000,
          message: "este servidor es sin estado: use POST /mcp (JSON-RPC 2.0); SSE no está disponible",
        },
      },
      405,
    ),
  );

  app.post("/mcp", async (c) => {
    if (!autorizado(c, d.mcpToken)) {
      return c.json(
        respuestaError(null, -32001, "token MCP inválido o ausente (Authorization: Bearer <mcp_token>)"),
        401,
      );
    }
    let recibido: unknown;
    try {
      recibido = await c.req.json();
    } catch {
      return c.json(respuestaError(null, -32700, "JSON inválido"), 400);
    }
    const lote = Array.isArray(recibido) ? (recibido as MensajeJsonRpc[]) : [recibido as MensajeJsonRpc];
    const salidas: Respuesta[] = [];
    for (const msg of lote) {
      const r = await manejar(d, msg);
      if (r !== null) salidas.push(r);
    }
    if (salidas.length === 0) return c.body(null, 202);
    return c.json(Array.isArray(recibido) ? salidas : salidas[0]);
  });

  return app;
}

export { VERSION };
