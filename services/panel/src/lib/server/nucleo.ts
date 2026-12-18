// nucleo.ts — singleton del nucleo para el panel (igual que en la web).
// En desarrollo aplica migraciones (SchemaGenerator, safe) y semillas; en
// producción el esquema se gestiona con el CLI del servicio api.

import { dev } from "$app/environment";
import {
  abrirNucleo, GestorAuth, sembrar,
  type BD, type Registro, type Servicio,
} from "$nucleo";

export interface NucleoPanel {
  bd: BD;
  reg: Registro;
  svc: Servicio;
  auth: GestorAuth;
}

let instancia: NucleoPanel | null = null;

export async function obtenerNucleo(): Promise<NucleoPanel> {
  if (instancia) return instancia;
  const env = process.env;
  const url = (env.DATABASE_URL ?? "data/panel.db").trim();
  const n = await abrirNucleo({ url, authToken: env.DATABASE_AUTH_TOKEN });
  const { bd, reg, svc } = n;
  if (dev) {
    await n.orm.schema.update({ safe: true, dropTables: false });
    await sembrar(svc, {
      adminUsuario: env.ADMIN_USUARIO ?? "admin",
      adminClave: env.ADMIN_CLAVE ?? "admin123",
    });
  }
  const jwt = env.JWT_SECRET;
  const ses = env.SESSION_SECRET;
  if (!dev && (!jwt || !ses)) {
    throw new Error("faltan JWT_SECRET y SESSION_SECRET en producción");
  }
  instancia = {
    bd,
    reg,
    svc,
    auth: new GestorAuth(svc, {
      jwtSecret: jwt ?? "dev-jwt-secret-no-usar-en-produccion-0123456789abcdef",
      sessionSecret: ses ?? "dev-session-secret-no-usar-en-produccion-0123456789abcdef",
      jwtTTLHoras: Number(env.JWT_TTL_HORAS ?? 0) || undefined,
      refreshTTLDias: Number(env.REFRESH_TTL_DIAS ?? 0) || undefined,
    }),
  };
  return instancia;
}

/** Nombre de la cookie de sesión del panel. */
export const COOKIE_SESION = "ss_panel";
