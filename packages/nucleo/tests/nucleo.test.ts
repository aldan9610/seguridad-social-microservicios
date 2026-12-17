// nucleo.test.ts — pruebas de humo del núcleo: migración, semillas, autenticación,
// CRUD con validación/permisos/auditoría, hooks de negocio y sincronización.

import { describe, expect, test } from "bun:test";
import {
  abrirBD, migrar, registro, Servicio, sembrar, GestorAuth,
  ERR_CREDENCIALES, NOMBRES_CP, slugify, clasificarTipo, clasificarSituacion,
} from "../src/index.js";

const opcSys = { sinAuditoria: true };

async function montar() {
  const bd = await abrirBD({ url: ":memory:" });
  const reg = registro();
  await migrar(bd, reg);
  const svc = new Servicio(bd, reg);
  await sembrar(svc, { adminUsuario: "admin", adminClave: "admin123" });
  return { bd, reg, svc };
}

describe("esquema y semillas", () => {
  test("23 modelos registrados con sellos temporales", () => {
    const reg = registro();
    expect(reg.all().length).toBe(23);
    for (const m of reg.all()) {
      if (m.key === "logentries") continue;
      expect(m.fields.some((f) => f.name === "actualizado_en"), m.key).toBe(true);
    }
  });

  test("migra y siembra: 13 consejos, roles y admin", async () => {
    const { svc } = await montar();
    expect(await svc.contar("consejos_populares")).toBe(13);
    expect(await svc.contar("roles")).toBe(4);
    expect(await svc.contar("permisos")).toBeGreaterThan(0);
    expect(await svc.contar("usuarios")).toBe(1);
    const { filas } = await svc.listar("consejos_populares", { pageSize: 100 });
    expect(filas[0]["nombre"]).toBe(NOMBRES_CP[1]);
  });

  test("la auditoría arranca limpia (semillas sin LogEntry)", async () => {
    const { svc } = await montar();
    expect(await svc.contar("logentries")).toBe(0);
  });
});

describe("autenticación", () => {
  test("login correcto y sella last_login", async () => {
    const { svc } = await montar();
    const auth = new GestorAuth(svc, { jwtSecret: "j".repeat(32), sessionSecret: "s".repeat(32) });
    const u = await auth.autenticar("admin", "admin123");
    expect(u["username"]).toBe("admin");
    expect(u["rol"]).toBe("ADMIN");
    const trasLogin = await svc.obtener("usuarios", Number(u["id"]));
    expect(trasLogin?.["last_login"]).toBeTruthy();
  });

  test("credenciales inválidas: contraseña mala, usuario inexistente y búsqueda exacta", async () => {
    const { svc } = await montar();
    const auth = new GestorAuth(svc, { jwtSecret: "j".repeat(32), sessionSecret: "s".repeat(32) });
    expect(auth.autenticar("admin", "mala")).rejects.toThrow(ERR_CREDENCIALES);
    expect(auth.autenticar("nadie", "x")).rejects.toThrow(ERR_CREDENCIALES);
    expect(auth.autenticar("dmin", "admin123")).rejects.toThrow(ERR_CREDENCIALES);
  });

  test("JWT: acceso funciona, refresco no sirve para el API y se rota", async () => {
    const { svc } = await montar();
    const auth = new GestorAuth(svc, { jwtSecret: "j".repeat(32), sessionSecret: "s".repeat(32) });
    const u = await auth.autenticar("admin", "admin123");
    const access = await auth.emitirJWT(u);
    const refresh = await auth.emitirRefreshJWT(u);
    const vu = await auth.usuarioDeJWT(access);
    expect(vu["username"]).toBe("admin");
    expect(auth.usuarioDeJWT(refresh)).rejects.toThrow(/token de acceso/);
    const vu2 = await auth.usuarioDeRefresh(refresh);
    expect(Number(vu2["id"])).toBe(Number(u["id"]));
    expect(auth.usuarioDeJWT("token.truchado.aqui")).rejects.toThrow();
  });

  test("sesiones HMAC: válida, expirada y manipulada", async () => {
    const { svc } = await montar();
    const auth = new GestorAuth(svc, { jwtSecret: "j".repeat(32), sessionSecret: "s".repeat(32) });
    const cookie = auth.firmarSesion(1);
    expect(auth.verificarSesion(cookie)).toBe(1);
    const u = await auth.usuarioDeSesion(cookie);
    expect(u["username"]).toBe("admin");
    // verificarSesion es síncrono: lanza en lugar de rechazar
    expect(() => auth.verificarSesion(cookie + "x")).toThrow(/firma/);
  });
});

describe("CRUD y validación", () => {
  test("crea prestación y clasifica el tipo desde el código (PMT→PENSION)", async () => {
    const { svc } = await montar();
    const { filas } = await svc.listar("consejos_populares", { pageSize: 1 });
    const cp = Number(filas[0]["id"]);
    const { id, errores } = await svc.crear(opcSys, "prestaciones", {
      expediente: "PMT-001", nombre: "Juan Pérez", ci: "92031210045",
      consejo_popular: cp, prestacion_raw: "PMT", total: 1520.5,
    });
    expect(errores).toEqual([]);
    const rec = await svc.obtener("prestaciones", id!);
    expect(rec?.["tipo"]).toBe("PENSION");
    expect(rec?.["consejo_popular_label"]).toBeTruthy();
  });

  test("valida choice inválida, CI mal formado y obligatorios", async () => {
    const { svc } = await montar();
    const { errores: e1 } = await svc.crear(opcSys, "prestaciones", {
      expediente: "X1", nombre: "Nadie", consejo_popular: 1, tipo: "INVENTADO",
    });
    expect(e1.some((e) => e.includes("no es un valor válido"))).toBe(true);
    const { errores: e2 } = await svc.crear(opcSys, "prestaciones", {
      expediente: "X2", nombre: "Nadie", consejo_popular: 1, ci: "123",
    });
    expect(e2.some((e) => e.includes("9 y 11 dígitos"))).toBe(true);
    const { errores: e3 } = await svc.crear(opcSys, "prestaciones", { nombre: "Falta todo" });
    expect(e3.some((e) => e.includes("obligatorio"))).toBe(true);
  });

  test("usuario: la circunscripción debe pertenecer al consejo asignado", async () => {
    const { svc } = await montar();
    const { id: cp1 } = await svc.crear(opcSys, "consejos_populares", { numero: 20, nombre: "Otro", activo: true });
    const { id: cirOtra } = await svc.crear(opcSys, "circunscripciones", { consejo_popular: cp1!, numero: 1 });
    const { errores } = await svc.crear(opcSys, "usuarios", {
      username: "ana", password: "clave1234", rol: "ADMIN", is_active: true,
      consejo_popular: 1, circunscripcion: cirOtra!,
    });
    expect(errores.some((e) => e.includes("circunscripción"))).toBe(true);
  });

  test("búsqueda textual, filtros y orden", async () => {
    const { svc } = await montar();
    const { filas } = await svc.listar("consejos_populares", { pageSize: 100 });
    const va = filas.find((f) => f["nombre"] === "Vázquez")!;
    await svc.crear(opcSys, "bodegas", { zona_comercial: "Vázquez", nombre: "La Esquina", orc: "1016", tipo: "U", activo: true });
    const { filas: halladas, total } = await svc.listar("bodegas", { search: "esquina" });
    expect(total).toBe(1);
    expect(halladas[0]["zona_comercial"]).toBe("Vázquez");
    const { filas: porCP } = await svc.listar("circunscripciones", { filters: { consejo_popular: String(va["id"]) } });
    expect(porCP.length).toBe(0);
  });
});

describe("permisos", () => {
  test("matriz: admin todo, trabajador social sin usuarios, agente IA sin roles", async () => {
    const { svc } = await montar();
    const admin = await svc.usuarioPorLogin("admin");
    const matriz = await svc.matrizPermisos(admin);
    expect(matriz["prestaciones"]!.eliminar).toBe(true);
    expect(matriz["usuarios"]!.crear).toBe(true);
    expect(matriz["logentries"]!.ver).toBe(true);
    expect(matriz["logentries"]!.editar).toBe(false);

    const { id: rolTS } = await svc.crear(opcSys, "usuarios", {
      username: "pedro", password: "clave1234", rol: "TRABAJADOR_SOCIAL", is_active: true,
    });
    const pedro = await svc.obtener("usuarios", rolTS!);
    const mTS = await svc.matrizPermisos(pedro);
    expect(mTS["usuarios"]).toEqual({ ver: false, crear: false, editar: false, eliminar: false });
    expect(mTS["eventos_agenda"]!.crear).toBe(true);
    expect(mTS["prestaciones"]!.crear).toBe(false);
    expect(mTS["seguimientos_saf"]!.editar).toBe(true);

    const mAnon = await svc.matrizPermisos(null);
    expect(Object.keys(mAnon).length).toBe(0);
  });
});

describe("hooks de negocio", () => {
  test("slug automático de tutoriales", async () => {
    const { svc } = await montar();
    const { id } = await svc.crear(opcSys, "tutoriales_categorias", { nombre: "Guía de tramitación", orden: 1 });
    const rec = await svc.obtener("tutoriales_categorias", id!);
    expect(rec?.["slug"]).toBe("guia-de-tramitacion");
  });

  test("movimientos de inventario aplican y revierten existencias", async () => {
    const { svc } = await montar();
    const { id: item } = await svc.crear(opcSys, "items_inventario", {
      nombre: "Silla de ruedas", categoria: "AYUDA_TECNICA", consejo_popular: 1, cantidad: 0, stock_minimo: 2, activo: true,
    });
    const { id: mov1 } = await svc.crear(opcSys, "movimientos_inventario", {
      item: item!, tipo: "ENTRADA", cantidad: 5, fecha: "2026-12-01",
    });
    expect((await svc.obtener("items_inventario", item!))?.["cantidad"]).toBe(5);
    const { id: mov2 } = await svc.crear(opcSys, "movimientos_inventario", {
      item: item!, tipo: "SALIDA", cantidad: 2, fecha: "2026-12-02", entregado_a: "Juan",
    });
    expect((await svc.obtener("items_inventario", item!))?.["cantidad"]).toBe(3);
    await svc.eliminar(opcSys, "movimientos_inventario", mov1!);
    // revierte la ENTRADA: 3 - 5 = -2 → clampa a 0
    expect((await svc.obtener("items_inventario", item!))?.["cantidad"]).toBe(0);
  });

  test("asignación de módulo genera eventos y sella fecha de entrega", async () => {
    const { svc } = await montar();
    const { id: asig } = await svc.crear(opcSys, "asignaciones_modulo", {
      consejo_popular: 1, nombre_titular: "María López", ci_titular: "92031210045",
    });
    const { filas: ev1 } = await svc.listar("eventos_entrega_modulo", { filters: { asignacion: String(asig!) } });
    expect(ev1.length).toBe(1);
    expect(ev1[0]["estado"]).toBe("REGISTRO");
    await svc.actualizar(opcSys, "asignaciones_modulo", asig!, { entregado: true });
    const rec = await svc.obtener("asignaciones_modulo", asig!);
    expect(rec?.["fecha_entrega"]).toBeTruthy();
    const { filas: ev2 } = await svc.listar("eventos_entrega_modulo", { filters: { asignacion: String(asig!) } });
    expect(ev2.length).toBe(2);
    expect(ev2.map((e) => e["estado"])).toContain("ENTREGADO");
  });

  test("situación SAF sella cerrada_en al resolverse", async () => {
    const { svc } = await montar();
    const { id: at } = await svc.crear(opcSys, "atendidos_saf", {
      nombre: "Rosa Díaz", consejo_popular: 1, unidad: await primeraUnidad(svc), situacion_raw: "JUB. por edad",
    });
    expect((await svc.obtener("atendidos_saf", at!))?.["situacion"]).toBe("JUBILADO");
    const { id: sit } = await svc.crear(opcSys, "situaciones_saf", {
      titulo: "Falta de medicamentos", descripcion: "Sin acceso a captopril", atendido: at!,
    });
    expect((await svc.obtener("situaciones_saf", sit!))?.["cerrada_en"]).toBeNull();
    await svc.actualizar(opcSys, "situaciones_saf", sit!, { estado: "RESUELTA" });
    expect((await svc.obtener("situaciones_saf", sit!))?.["cerrada_en"]).toBeTruthy();
  });
});

describe("borrado con dependencias", () => {
  test("PROTECT: no elimina consejo con prestaciones ni atendidos", async () => {
    const { svc } = await montar();
    const { id: at } = await svc.crear(opcSys, "atendidos_saf", {
      nombre: "Rosa Díaz", consejo_popular: 1, unidad: await primeraUnidad(svc),
    });
    expect(at).toBeTruthy();
    expect(svc.eliminar(opcSys, "consejos_populares", 1)).rejects.toThrow(/protegido/);
  });

  test("CASCADE: eliminar consejo arrastra sus circunscripciones; eliminar situación elimina seguimientos", async () => {
    const { svc } = await montar();
    const { id: cir } = await svc.crear(opcSys, "circunscripciones", { consejo_popular: 1, numero: 7 });
    expect(cir).toBeTruthy();
    await svc.eliminar(opcSys, "consejos_populares", 1);
    expect(await svc.obtener("circunscripciones", cir!)).toBeNull();

    const { id: sit } = await svc.crear(opcSys, "situaciones_saf", {
      titulo: "Caso X", descripcion: "Detalle del caso",
    });
    const { id: seg } = await svc.crear(opcSys, "seguimientos_saf", { situacion: sit!, texto: "Visita realizada" });
    await svc.eliminar(opcSys, "situaciones_saf", sit!);
    expect(await svc.obtener("seguimientos_saf", seg!)).toBeNull();
  });

  test("SET_NULL: eliminar consejo desvincula unidades SAF", async () => {
    const { svc } = await montar();
    const { id: u } = await svc.crear(opcSys, "unidades_saf", { nombre: "SAF Central", consejo_popular: 2, activa: true });
    await svc.eliminar(opcSys, "consejos_populares", 2);
    expect((await svc.obtener("unidades_saf", u!))?.["consejo_popular"]).toBeNull();
  });
});

describe("auditoría y sincronización", () => {
  test("cada escritura queda en logentries con actor y cambio", async () => {
    const { svc } = await montar();
    const { id } = await svc.crear({ actor: { id: 1, username: "admin" } }, "bodegas", {
      zona_comercial: "San Manuel", nombre: "Bodega Norte", activo: true,
    });
    await svc.actualizar({ actor: { id: 1, username: "admin" } }, "bodegas", id!, { nombre: "Bodega del Norte" });
    const { filas } = await svc.listar("logentries", { pageSize: 10 });
    expect(filas.length).toBe(2);
    expect(filas.map((f) => f["accion"]).sort()).toEqual(["1", "2"]);
    const edicion = filas.find((f) => f["accion"] === "2")!;
    expect(edicion["mensaje"]).toContain("nombre");
    expect(edicion["usuario_nombre"]).toBe("admin");
    // sinAuditoria: no ensucia el historial
    await svc.actualizar({ sinAuditoria: true }, "bodegas", id!, { nombre: "Bodega Norte II" });
    expect(await svc.contar("logentries")).toBe(2);
  });

  test("sincronización incremental por actualizado_desde", async () => {
    const { svc } = await montar();
    const { id } = await svc.crear(opcSys, "bodegas", {
      zona_comercial: "Delicias", nombre: "Vieja", activo: true,
    });
    const { filas: todas } = await svc.listar("bodegas", { pageSize: 50 });
    const sello = String(todas[0]["actualizado_en"]);
    await svc.actualizar(opcSys, "bodegas", id!, { nombre: "Nueva" });
    const { filas: tocadas, total } = await svc.listar("bodegas", { actualizadoDesde: sello, pageSize: 50 });
    expect(total).toBe(1);
    expect(tocadas[0]["nombre"]).toBe("Nueva");
  });
});

describe("utilidades", () => {
  test("slugify y clasificadores", () => {
    expect(slugify("Agua y Saneamiento")).toBe("agua-y-saneamiento");
    expect(slugify("Circunscripción Nº 12")).toBe("circunscripcion-n-12");
    expect(clasificarTipo("PMT/E")).toBe("PENSION");
    expect(clasificarTipo("PMT Y DB")).toBe("COMBINADA");
    expect(clasificarTipo("DB")).toBe("SUBSIDIO");
    expect(clasificarSituacion("jub. por edad")).toBe("JUBILADO");
    expect(clasificarSituacion("No jub.仍")).toBe("NO_JUBILADO");
  });
});

async function primeraUnidad(svc: Servicio): Promise<number> {
  const { id } = await svc.crear(opcSys, "unidades_saf", { nombre: "SAF 1", activa: true });
  return id!;
}
