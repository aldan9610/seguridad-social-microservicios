// main.ts — CLI local del servicio mcp:
//   bun run main.ts serve    → migrar + sembrar + servir MCP en el puerto 9092

import { abrirNucleo, sembrar } from "@seguridad-social/nucleo";
import { prepararMcp } from "./src/arranque.js";

const comando = process.argv[2] ?? "serve";

function urlBD(): string {
  return (process.env.DATABASE_URL ?? "data/mcp.db").trim();
}

switch (comando) {
  case "serve": {
    const { app, bd } = await prepararMcp({ migrarAlArrancar: true, sembrarAlArrancar: true });
    Bun.serve({
      port: Number(process.env.PORT ?? 9092),
      fetch(req) {
        return app.fetch(req);
      },
    });
    console.log(`mcp escuchando en http://localhost:${process.env.PORT ?? 9092}/mcp (orm: mikro-orm/libsql, bd: ${bd.url})`);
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
