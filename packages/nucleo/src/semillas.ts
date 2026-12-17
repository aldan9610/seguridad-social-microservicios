// semillas.ts — datos iniciales idempotentes: usuario administrador y los 13
// consejos populares reales del municipio Puerto Padre (equivalente a
// createsuperuser + cargar_mapa del proyecto Django), roles y matriz de
// permisos (port de internal/seeds/seeds.go).

import type { Rec } from "./bd.js";
import type { Servicio } from "./servicio.js";

/** Nombres oficiales de los consejos populares de Puerto Padre (los urbanos
 * 1-4 corresponden a la cabecera municipal). */
export const NOMBRES_CP: Record<number, string> = {
  1: "Puerto Padre 1",
  2: "Puerto Padre 2",
  3: "Puerto Padre 3",
  4: "Puerto Padre 4",
  5: "Vázquez",
  6: "San Manuel",
  7: "Delicias",
  8: "Maniabón",
  9: "Guabineyón",
  10: "Velazco",
  11: "Cordero",
  12: "Molinet",
  13: "Babiney",
};

export interface ConfigSemillas {
  adminUsuario: string;
  adminClave: string;
}

/** Ejecuta las semillas idempotentes. No genera LogEntry: la auditoría
 * arranca limpia en cada instalación. */
export async function sembrar(svc: Servicio, cfg: ConfigSemillas): Promise<void> {
  const opc = { sinAuditoria: true };
  await sembrarConsejos(svc, opc);
  await sembrarAdmin(svc, opc, cfg);
  await sembrarRolesPermisos(svc, opc);
}

async function sembrarConsejos(svc: Servicio, opc: { sinAuditoria: boolean }): Promise<void> {
  const total = await svc.contar("consejos_populares");
  if (total > 0) return; // ya sembrado
  for (let numero = 1; numero <= 13; numero++) {
    const { errores, id } = await svc.crear(opc, "consejos_populares", {
      numero,
      nombre: NOMBRES_CP[numero],
      activo: true,
    });
    if (errores.length > 0) throw new Error(`consejo popular ${numero}: ${errores.join("; ")}`);
    if (!id) throw new Error(`consejo popular ${numero}: sin id devuelto`);
  }
}

async function sembrarAdmin(
  svc: Servicio,
  opc: { sinAuditoria: boolean },
  cfg: ConfigSemillas,
): Promise<void> {
  const total = await svc.contar("usuarios");
  if (total > 0) return;
  const { errores } = await svc.crear(opc, "usuarios", {
    username: cfg.adminUsuario,
    password: cfg.adminClave,
    first_name: "Administrador",
    last_name: "del Sistema",
    rol: "ADMIN",
    is_active: true,
    is_staff: true,
    is_superuser: true,
  });
  if (errores.length > 0) throw new Error(`usuario admin: ${errores.join("; ")}`);
}

async function sembrarRolesPermisos(
  svc: Servicio,
  opc: { sinAuditoria: boolean },
): Promise<void> {
  const totalRoles = await svc.contar("roles");
  if (totalRoles === 0) {
    const roles: Rec[] = [
      {
        nombre: "ADMIN",
        descripcion: "Administrador pleno: acceso total al panel, al API y a la gestión de usuarios, roles y permisos.",
        es_superusuario: true,
      },
      {
        nombre: "DIRECCION",
        descripcion: "Dirección Municipal: consulta toda la información y gestiona prestaciones, agenda e inventario, sin eliminar registros.",
        es_superusuario: false,
      },
      {
        nombre: "TRABAJADOR_SOCIAL",
        descripcion: "Trabajador social de terreno: consulta y gestiona su trabajo diario (agenda, SAF, módulos, mapa), sin acceso a administración.",
        es_superusuario: false,
      },
      {
        nombre: "AGENTE_IA",
        descripcion: "Agente de IA conectado vía MCP (Model Context Protocol): CRUD de los datos operativos del municipio; los modelos de administración (usuarios, roles, permisos) quedan vetados por ser sensibles.",
        es_superusuario: false,
      },
    ];
    for (const r of roles) {
      const { errores } = await svc.crear(opc, "roles", r);
      if (errores.length > 0) throw new Error(`rol ${r["nombre"]}: ${errores.join("; ")}`);
    }
  }
  const totalPermisos = await svc.contar("permisos");
  if (totalPermisos > 0) return;

  // ids de rol por nombre (el permiso referencia al rol por FK)
  const { filas: roles } = await svc.listar("roles", { pageSize: 100 });
  const idRol = new Map<string, number>();
  for (const r of roles) idRol.set(String(r["nombre"]), Number(r["id"]));

  // matriz por rol: modelos de menú (no internos) × permisos
  const domenu = svc.registry().menuModelsPublico().map((m) => m.key);

  // DIRECCIÓN: ver/crear/editar todo lo de dominio, no eliminar
  for (const key of domenu) {
    const { errores } = await svc.crear(opc, "permisos", {
      rol: idRol.get("DIRECCION"),
      modelo: key,
      puede_ver: true,
      puede_crear: true,
      puede_editar: true,
      puede_eliminar: false,
    });
    if (errores.length > 0) throw new Error(`permiso DIRECCION/${key}: ${errores.join("; ")}`);
  }

  // TRABAJADOR SOCIAL: ver todo; crear/editar solo su ámbito operativo.
  // Claves corregidas (hallazgo H-1 del cliente Android): seguimientos_saf,
  // eventos_entrega_modulo y ubicaciones_asistenciado — las claves
  // «seguimientos_situaciones», «entregas_modulo» y
  // «ubicaciones_asistenciados» no casaban con ningún modelo.
  const operativo = new Set([
    "eventos_agenda",
    "atendidos_saf",
    "situaciones_saf",
    "asignaciones_modulo",
    "movimientos_inventario",
    "ubicaciones_asistenciado",
  ]);
  for (const key of domenu) {
    const { errores } = await svc.crear(opc, "permisos", {
      rol: idRol.get("TRABAJADOR_SOCIAL"),
      modelo: key,
      puede_ver: true,
      puede_crear: operativo.has(key),
      puede_editar: operativo.has(key),
      puede_eliminar: false,
    });
    if (errores.length > 0) throw new Error(`permiso TRABAJADOR_SOCIAL/${key}: ${errores.join("; ")}`);
  }
  // ámbito operativo fuera del menú (menu:false): seguimientos de las
  // situaciones SAF y eventos de entrega del módulo son trabajo de terreno.
  for (const key of ["seguimientos_saf", "eventos_entrega_modulo"]) {
    const { errores } = await svc.crear(opc, "permisos", {
      rol: idRol.get("TRABAJADOR_SOCIAL"),
      modelo: key,
      puede_ver: true,
      puede_crear: true,
      puede_editar: true,
      puede_eliminar: false,
    });
    if (errores.length > 0) throw new Error(`permiso TRABAJADOR_SOCIAL/${key}: ${errores.join("; ")}`);
  }

  // AGENTE_IA (MCP): CRUD completo de los modelos de menú; los sensibles
  // (usuarios, roles, permisos) se vetan en permisoPara y el historial queda
  // en lectura (logentries es solo lectura por diseño).
  const idAgente = idRol.get("AGENTE_IA") ?? 0;
  if (idAgente !== 0) {
    for (const key of domenu) {
      const { errores } = await svc.crear(opc, "permisos", {
        rol: idAgente,
        modelo: key,
        puede_ver: true,
        puede_crear: true,
        puede_editar: true,
        puede_eliminar: true,
      });
      if (errores.length > 0) throw new Error(`permiso AGENTE_IA/${key}: ${errores.join("; ")}`);
    }
  }
}
