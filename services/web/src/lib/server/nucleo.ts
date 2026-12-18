// nucleo.ts — singleton del nucleo para la web: MikroORM + servicio + auth.
// En desarrollo (vite dev) aplica migraciones (SchemaGenerator, safe) y
// semillas automáticamente; en producción el esquema se gestiona con el CLI
// del servicio api.

import { dev } from "$app/environment";
import {
  abrirNucleo, GestorAuth, sembrar,
  type BD, type Registro, type Servicio as ServicioNucleo,
} from "$nucleo";

export interface NucleoWeb {
  bd: BD;
  reg: Registro;
  svc: ServicioNucleo;
  auth: GestorAuth;
}

let instancia: NucleoWeb | null = null;

export async function obtenerNucleo(): Promise<NucleoWeb> {
	if (instancia) return instancia;
	const env = process.env;
	const url = (env.DATABASE_URL ?? "data/web.db").trim();
	console.log(`[web/nucleo] abriendo BD: ${url} (dev=${dev})`);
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

/** Nombre de la cookie de sesión de la app web (igual que el monolito). */
export const COOKIE_SESION = "ss_sesion";
