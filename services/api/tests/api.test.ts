// api.test.ts — pruebas de humo del servicio api: auth, CRUD con permisos y
// ETag, sincronización incremental, Excel y documentación.

import { describe, expect, test } from "bun:test";
import {
  abrirBD, GestorAuth, migrar, registro, sembrar, Servicio,
} from "@seguridad-social/nucleo";
import { nuevaApp, type Depos } from "../src/app.js";

const SECRETOS = { jwtSecret: "j".repeat(32), sessionSecret: "s".repeat(32) };

async function montar() {
  const bd = await abrirBD({ url: ":memory:" });
  const reg = registro();
  await migrar(bd, reg);
  const svc = new Servicio(bd, reg);
  await sembrar(svc, { adminUsuario: "admin", adminClave: "admin123" });
  const auth = new GestorAuth(svc, SECRETOS);
  const d: Depos = { svc, auth, bd, sistema: "test-api" };
  return { app: nuevaApp(d), d, svc };
}

async function login(app: ReturnType<typeof nuevaApp>, usuario: string, password: string): Promise<string> {
  const res = await app.request("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ usuario, password }),
  });
  expect(res.status).toBe(200);
  const cuerpo = (await res.json()) as { token: string };
  return cuerpo.token;
}

function authz(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

describe("api", () => {
  test("health público y login", async () => {
    const { app } = await montar();
    const salud = await app.request("/api/v1/health");
    expect(salud.status).toBe(200);
    expect(((await salud.json()) as { motor_bd: string }).motor_bd).toBe("bun-sqlite");

    const mala = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usuario: "admin", password: "mala" }),
    });
    expect(mala.status).toBe(401);

    const token = await login(app, "admin", "admin123");
    expect(token.split(".")).toHaveLength(3); // JWT
  });

  test("ruta protegida exige Bearer; /modelos entrega los 23 modelos", async () => {
    const { app } = await montar();
    const sin = await app.request("/api/v1/modelos");
    expect(sin.status).toBe(401);
    const token = await login(app, "admin", "admin123");
    const res = await app.request("/api/v1/modelos", { headers: authz(token) });
    expect(res.status).toBe(200);
    const modelos = (await res.json()) as { clave: string }[];
    expect(modelos.length).toBe(23);
    const permisos = await app.request("/api/v1/auth/permisos", { headers: authz(token) });
    const matriz = (await permisos.json()) as { permisos: Record<string, { ver: boolean }> };
    expect(matriz.permisos["prestaciones"].ver).toBe(true);
  });

  test("CRUD completo con ETag e If-Match (412 en conflicto)", async () => {
    const { app } = await montar();
    const token = await login(app, "admin", "admin123");

    const creada = await app.request("/api/v1/bodegas", {
      method: "POST",
      headers: authz(token),
      body: JSON.stringify({ zona_comercial: "Vázquez", nombre: "La Esquina", tipo: "U" }),
    });
    expect(creada.status).toBe(201);
    const etag = creada.headers.get("ETag");
    expect(etag).toBeTruthy();
    const bodega = (await creada.json()) as { id: number };

    const una = await app.request(`/api/v1/bodegas/${bodega.id}`, { headers: authz(token) });
    expect(una.status).toBe(200);
    expect(una.headers.get("ETag")).toBe(etag);
    const cacheada = await app.request(`/api/v1/bodegas/${bodega.id}`, {
      headers: { ...authz(token), "If-None-Match": etag! },
    });
    expect(cacheada.status).toBe(304);

    // If-Match desigual → 412 (concurrencia optimista)
    const conflicto = await app.request(`/api/v1/bodegas/${bodega.id}`, {
      method: "PATCH",
      headers: { ...authz(token), "If-Match": '"otra-version"' },
      body: JSON.stringify({ nombre: "La Esquina Nueva" }),
    });
    expect(conflicto.status).toBe(412);

    const editada = await app.request(`/api/v1/bodegas/${bodega.id}`, {
      method: "PATCH",
      headers: { ...authz(token), "If-Match": etag! },
      body: JSON.stringify({ nombre: "La Esquina Nueva" }),
    });
    expect(editada.status).toBe(200);
    expect(((await editada.json()) as { nombre: string }).nombre).toBe("La Esquina Nueva");

    const borrada = await app.request(`/api/v1/bodegas/${bodega.id}`, {
      method: "DELETE",
      headers: authz(token),
    });
    expect(borrada.status).toBe(200);
    expect(((await borrada.json()) as { eliminado: boolean }).eliminado).toBe(true);
  });

  test("permisos: un trabajador social no puede crear usuarios (403)", async () => {
    const { app, svc } = await montar();
    const { errores } = await svc.crear({ sinAuditoria: true }, "usuarios", {
      username: "pedro", password: "clave1234", rol: "TRABAJADOR_SOCIAL", is_active: true,
    });
    expect(errores).toEqual([]);
    const token = await login(app, "pedro", "clave1234");
    const res = await app.request("/api/v1/usuarios", {
      method: "POST",
      headers: authz(token),
      body: JSON.stringify({ username: "x", password: "y" }),
    });
    expect(res.status).toBe(403);
    // y sí puede leer prestaciones (solo lectura para su rol)
    const leer = await app.request("/api/v1/prestaciones", { headers: authz(token) });
    expect(leer.status).toBe(200);
  });

  test("validación → 422 con la lista de errores", async () => {
    const { app } = await montar();
    const token = await login(app, "admin", "admin123");
    const res = await app.request("/api/v1/prestaciones", {
      method: "POST",
      headers: authz(token),
      body: JSON.stringify({ nombre: "Falta expediente", ci: "12" }),
    });
    expect(res.status).toBe(422);
    const { errores } = (await res.json()) as { errores: string[] };
    expect(errores.some((e) => e.includes("expediente"))).toBe(true);
    expect(errores.some((e) => e.includes("9 y 11 dígitos"))).toBe(true);
  });

  test("sincronización incremental ?actualizado_desde=", async () => {
    const { app, svc } = await montar();
    const token = await login(app, "admin", "admin123");
    const { id } = await svc.crear({ sinAuditoria: true }, "bodegas", {
      zona_comercial: "Delicias", nombre: "Vieja", tipo: "R",
    });
    const { filas } = await svc.listar("bodegas", { pageSize: 1 });
    const sello = String(filas[0]["actualizado_en"]);
    await svc.actualizar({ sinAuditoria: true }, "bodegas", id!, { nombre: "Nueva" });
    const res = await app.request(`/api/v1/bodegas?actualizado_desde=${encodeURIComponent(sello)}`, {
      headers: authz(token),
    });
    const cuerpo = (await res.json()) as { total: number; resultados: { nombre: string }[] };
    expect(cuerpo.total).toBe(1);
    expect(cuerpo.resultados[0].nombre).toBe("Nueva");
  });

  test("Excel: exportar e importar en ciclo redondo (upsert por id)", async () => {
    const { app, svc } = await montar();
    const token = await login(app, "admin", "admin123");
    await svc.crear({ sinAuditoria: true }, "bodegas", {
      zona_comercial: "San Manuel", nombre: "Bodega Uno", tipo: "U", activo: true,
    });

    const exportado = await app.request("/api/v1/bodegas/exportar.xlsx", { headers: authz(token) });
    expect(exportado.status).toBe(200);
    expect(exportado.headers.get("Content-Type")).toContain("spreadsheetml");
    const buffer = await exportado.arrayBuffer();
    expect(buffer.byteLength).toBeGreaterThan(1000);

    // reimporta el mismo libro: el id existe → actualizado
    const form = new FormData();
    form.append("archivo", new File([buffer], "bodegas.xlsx"));
    const importado = await app.request("/api/v1/bodegas/importar.xlsx", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    expect(importado.status).toBe(200);
    const res = (await importado.json()) as { insertados: number; actualizados: number };
    expect(res.insertados).toBe(0);
    expect(res.actualizados).toBe(1);
  });

  test("logentries es solo lectura vía API (405) y /docs genera referencia", async () => {
    const { app } = await montar();
    const token = await login(app, "admin", "admin123");
    const crear = await app.request("/api/v1/logentries", {
      method: "POST",
      headers: authz(token),
      body: JSON.stringify({ modelo: "bodegas" }),
    });
    expect(crear.status).toBe(405);

    const contrato = await app.request("/openapi.json");
    expect(contrato.status).toBe(200);
    const spec = (await contrato.json()) as { paths: Record<string, unknown> };
    expect(Object.keys(spec.paths).some((p) => p === "/api/v1/prestaciones")).toBe(true);

    const docs = await app.request("/docs");
    expect(docs.status).toBe(200);
    expect((await docs.text())).toContain("Seguridad Social API");
  });
});
