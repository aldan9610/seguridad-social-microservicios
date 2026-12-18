// main.ts — CLI local del servicio api (equivalente al binario del monolito):
//   bun run main.ts serve    → migrar + sembrar + servir en el puerto 8081
//   bun run main.ts migrar   → crea el esquema con el SchemaGenerator del ORM
//   bun run main.ts sembrar  → siembra consejos, roles, permisos y admin

import { abrirNucleo, sembrar } from "@seguridad-social/nucleo";
import { prepararApi } from "./src/arranque.js";

const comando = process.argv[2] ?? "serve";

function urlBD(): string {
  return (process.env.DATABASE_URL ?? "data/api.db").trim();
}

switch (comando) {
  case "serve": {
    const { app, bd } = await prepararApi({ migrarAlArrancar: true, sembrarAlArrancar: true });
    Bun.serve({
      port: Number(process.env.PORT ?? 8081),
      fetch(req) {
        return app.fetch(req);
      },
    });
    console.log(`api escuchando en http://localhost:${process.env.PORT ?? 8081} (orm: mikro-orm/libsql, bd: ${bd.url})`);
    break;
  }
  case "migrar": {
    const n = await abrirNucleo({ url: urlBD(), authToken: process.env.DATABASE_AUTH_TOKEN, migrar: true });
    console.log(`migración ORM aplicada en ${n.bd.url}`);
    await n.orm.close(true);
    break;
  }
  case "sembrar": {
    const n = await abrirNucleo({ url: urlBD(), authToken: process.env.DATABASE_AUTH_TOKEN });
    await sembrar(n.svc, {
      adminUsuario: process.env.ADMIN_USUARIO ?? "admin",
      adminClave: process.env.ADMIN_CLAVE ?? "admin",
    });
    console.log(`semillas aplicadas en ${n.bd.url}`);
    await n.orm.close(true);
    break;
  }
  default:
    console.error("uso: bun run main.ts [serve|migrar|sembrar]");
    process.exit(1);
}
