// index.ts — superficie pública del paquete nucleo: una única fuente de
// verdad del dominio (esquema, reglas, permisos, auth, semillas) usada por
// los cuatro servicios del monorepo. La persistencia corre sobre MikroORM.

export * from "./tipos.js";
export * from "./campos.js";
export * from "./modelos.js";
export * from "./orm.js";
export * from "./bd.js";
export * from "./repo.js";
export * from "./servicio.js";
export * from "./auth.js";
export * from "./semillas.js";

import { iniciarORM, contexto, migrarORM, type NucleoORM } from "./orm.js";
import { registro } from "./modelos.js";
import { Servicio } from "./servicio.js";

export interface OpcionesNucleo {
  /** archivo local, ":memory:" o URL libsql:// de Turso */
  url: string;
  /** token de Turso (remoto) */
  authToken?: string;
  /** crea el esquema con el SchemaGenerator del ORM */
  migrar?: boolean;
}

/** Abre el nucleo completo: MikroORM + registro + servicio (+ fachada BD). */
export async function abrirNucleo(opc: OpcionesNucleo): Promise<NucleoORM & {
  reg: ReturnType<typeof registro>;
  svc: Servicio;
}> {
  const reg = registro();
  const orm = await iniciarORM(reg, { url: opc.url, authToken: opc.authToken });
  if (opc.migrar) await migrarORM(orm);
  const ctx = contexto(orm, reg, opc.url);
  const svc = new Servicio(ctx.em, reg, ctx.entidad, ctx.bd);
  return { ...ctx, reg, svc };
}
