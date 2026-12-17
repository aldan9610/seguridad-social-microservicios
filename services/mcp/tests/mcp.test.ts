// mcp.test.ts — pruebas del servidor MCP: auth por token, handshake
// initialize, tools/list, y las herramientas de CRUD/historial vía tools/call.

import { describe, expect, test } from "bun:test";
import {
  abrirBD, migrar, registro, sembrar, Servicio,
} from "@seguridad-social/nucleo";
import { nuevaAppMcp } from "../src/app.js";
import type { DeposMcp } from "../src/herramientas.js";

const TOKEN = "token-de-prueba";

async function montar() {
  const bd = await abrirBD({ url: ":memory:" });
  const reg = registro();
  await migrar(bd, reg);
  const svc = new Servicio(bd, reg);
  await sembrar(svc, { adminUsuario: "admin", adminClave: "admin123" });
  const d: DeposMcp = {
    svc, bd, rolAgente: "AGENTE_IA", usuarioAgente: "agente-ia",
    version: "1.0.0", mcpToken: TOKEN,
  };
  return { app: nuevaAppMcp(d), d, svc };
}

interface RespJsonRpc {
  jsonrpc: string;
  id?: unknown;
  result?: any;
  error?: { code: number; message: string };
}

async function llamar(
  app: ReturnType<typeof nuevaAppMcp>,
  cuerpo: object,
  token: string = TOKEN,
): Promise<{ status: number; json: RespJsonRpc }> {
  const res = await app.request("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(cuerpo),
  });
  const texto = await res.text();
  return { status: res.status, json: texto ? (JSON.parse(texto) as RespJsonRpc) : ({} as RespJsonRpc) };
}

async function tool(app: ReturnType<typeof nuevaAppMcp>, name: string, args: object = {}): Promise<any> {
  const { json } = await llamar(app, {
    jsonrpc: "2.0", id: 1, method: "tools/call",
    params: { name, arguments: args },
  });
  expect(json.result).toBeTruthy();
  const result = json.result as { content: { type: string; text: string }[]; isError?: boolean };
  expect(result.content?.[0]?.type).toBe("text");
  let datos: unknown;
  try {
    datos = JSON.parse(result.content[0].text);
  } catch {
    datos = result.content[0].text; // los errores son texto plano
  }
  return { isError: result.isError === true, datos };
}

describe("servidor mcp", () => {
  test("exige token Bearer; token malo → -32001", async () => {
    const { app } = await montar();
    const sin = await llamar(app, { jsonrpc: "2.0", id: 1, method: "tools/list" }, "");
    expect(sin.status).toBe(401);
    expect(sin.json.error?.code).toBe(-32001);
    const malo = await llamar(app, { jsonrpc: "2.0", id: 1, method: "tools/list" }, "otro");
    expect(malo.status).toBe(401);
  });

  test("initialize + ping + notifications → 202", async () => {
    const { app } = await montar();
    const init = await llamar(app, { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect(init.json.result?.serverInfo).toEqual({
      name: "seguridad-social-mcp",
      version: "1.0.0",
    });
    expect((init.json.result as any).protocolVersion).toBe("2025-03-26");
    const ping = await llamar(app, { jsonrpc: "2.0", id: 2, method: "ping" });
    expect(ping.json.result).toEqual({});
    const noti = await app.request("/mcp", {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(noti.status).toBe(202);
    const metodoRaro = await llamar(app, { jsonrpc: "2.0", id: 3, method: "resources/list" });
    expect(metodoRaro.json.error?.code).toBe(-32601);
  });

  test("tools/list expone las 10 herramientas", async () => {
    const { app } = await montar();
    const { json } = await llamar(app, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (json.result as { tools: { name: string }[] }).tools;
    expect(tools.map((t) => t.name).sort()).toEqual([
      "actualizar_registro", "crear_registro", "eliminar_registro", "esquema_modelo",
      "estado_sistema", "historial_objeto", "historial_reciente", "listar_modelos",
      "listar_registros", "obtener_registro",
    ]);
  });

  test("listar_modelos filtra por permisos (sin usuarios/roles/permisos)", async () => {
    const { app } = await montar();
    const { isError, datos } = await tool(app, "listar_modelos");
    expect(isError).toBe(false);
    const claves = (datos as { modelos: { modelo: string }[] }).modelos.map((m) => m.modelo);
    expect(claves).toContain("prestaciones");
    expect(claves).toContain("logentries"); // menu:true y lectura por defecto (como en el Go)
    expect(claves).not.toContain("usuarios");
    expect(claves).not.toContain("roles");
    expect(claves).not.toContain("permisos");
  });

  test("esquema_modelo entrega campos, opciones y ayuda", async () => {
    const { app } = await montar();
    const { isError, datos } = await tool(app, "esquema_modelo", { modelo: "prestaciones" });
    expect(isError).toBe(false);
    const campos = (datos as { campos: Record<string, any>[] }).campos;
    const tipo = campos.find((c) => c.campo === "tipo")!;
    expect(tipo.opciones.length).toBe(4);
    expect(campos.find((c) => c.campo === "expediente")!.obligatorio).toBe(true);
    const desconocido = await tool(app, "esquema_modelo", { modelo: "noexiste" });
    expect(desconocido.isError).toBe(true);
  });

  test("ciclo completo: crear → obtener → actualizar → historial → eliminar", async () => {
    const { app } = await montar();
    const crear = await tool(app, "crear_registro", {
      modelo: "bodegas",
      datos: { zona_comercial: "Vázquez", nombre: "La Central", tipo: "U" },
    });
    expect(crear.isError).toBe(false);
    const id = (crear.datos as { id: number }).id;
    expect(id).toBeGreaterThan(0);

    const obtenido = await tool(app, "obtener_registro", { modelo: "bodegas", id });
    expect((obtenido.datos as { nombre: string }).nombre).toBe("La Central");

    const act = await tool(app, "actualizar_registro", {
      modelo: "bodegas", id, datos: { nombre: "La Central II" },
    });
    expect(act.isError).toBe(false);
    expect((act.datos as { registro: { nombre: string } }).registro.nombre).toBe("La Central II");

    const hist = await tool(app, "historial_objeto", { modelo: "bodegas", id });
    const entradas = (hist.datos as { entradas: Record<string, string>[] }).entradas;
    expect(entradas.length).toBe(2);
    expect(entradas.every((e) => e.usuario === "agente-ia")).toBe(true);

    const recientes = await tool(app, "historial_reciente", { accion: "ADICION", modelo: "bodegas" });
    expect(((recientes.datos as { total: number }).total) >= 1).toBe(true);

    const eli = await tool(app, "eliminar_registro", { modelo: "bodegas", id });
    expect((eli.datos as { eliminado: boolean }).eliminado).toBe(true);
    expect((eli.datos as { objeto: string }).objeto).toContain("La Central II");
  });

  test("validación y permisos llegan como isError", async () => {
    const { app } = await montar();
    const mal = await tool(app, "crear_registro", {
      modelo: "prestaciones",
      datos: { nombre: "Falta todo", ci: "12", tipo: "INVENTADO" },
    });
    expect(mal.isError).toBe(true);
    expect((mal.datos as string)).toContain("validación falló");

    const vetado = await tool(app, "crear_registro", {
      modelo: "usuarios",
      datos: { username: "x", password: "y" },
    });
    expect(vetado.isError).toBe(true);
    expect((vetado.datos as string)).toContain("permiso");

    const inexistente = await tool(app, "herramienta_fantasma", {});
    expect(inexistente.isError).toBe(true);
  });

  test("estado_sistema informa motor y nota serverless", async () => {
    const { app } = await montar();
    const { isError, datos } = await tool(app, "estado_sistema");
    expect(isError).toBe(false);
    const estado = datos as Record<string, unknown>;
    expect(estado["motor_bd"]).toBe("bun-sqlite");
    expect(estado["ping_bd"]).toBe(true);
    expect(String(estado["nota"])).toContain("serverless");
  });
});
