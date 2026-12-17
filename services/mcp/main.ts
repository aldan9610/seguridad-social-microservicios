// main.ts — CLI local del servicio mcp:
//   bun run main.ts serve    → migrar + sembrar + servir MCP en el puerto 9092

import { migrar, sembrar } from "@seguridad-social/nucleo";
import { prepararMcp, abrirDatos } from "./src/arranque.js";

const comando = process.argv[2] ?? "serve";

switch (comando) {
  case "serve": {
    const { app, bd } = await prepararMcp({ migrarAlArrancar: true, sembrarAlArrancar: true });
    Bun.serve({
      port: Number(process.env.PORT ?? 9092),
      fetch(req) {
        return app.fetch(req);
      },
    });
    console.log(`mcp escuchando en http://localhost:${process.env.PORT ?? 9092}/mcp (motor: ${bd.motor}, bd: ${bd.url})`);
    break;
  }
  case "migrar": {
    const { bd, reg } = await abrirDatos();
    await migrar(bd, reg);
    console.log(`migración aplicada en ${bd.url} (${bd.motor})`);
    await bd.cerrar();
    break;
  }
  case "sembrar": {
    const { svc, bd } = await abrirDatos();
    await sembrar(svc, {
      adminUsuario: process.env.ADMIN_USUARIO ?? "admin",
      adminClave: process.env.ADMIN_CLAVE ?? "admin",
    });
    console.log(`semillas aplicadas en ${bd.url}`);
    await bd.cerrar();
    break;
  }
  default:
    console.error("uso: bun run main.ts [serve|migrar|sembrar]");
    process.exit(1);
}
