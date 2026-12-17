// main.ts — CLI local del servicio api (equivalente al binario del monolito):
//   bun run main.ts serve    → migrar + sembrar + servir en el puerto 8081
//   bun run main.ts migrar   → aplica el DDL a la BD configurada
//   bun run main.ts sembrar  → siembra consejos, roles, permisos y admin

import { migrar, sembrar } from "@seguridad-social/nucleo";
import { prepararApi, abrirDatos } from "./src/arranque.js";

const comando = process.argv[2] ?? "serve";

switch (comando) {
  case "serve": {
    const { app, bd } = await prepararApi({ migrarAlArrancar: true, sembrarAlArrancar: true });
    Bun.serve({
      port: Number(process.env.PORT ?? 8081),
      fetch(req) {
        return app.fetch(req);
      },
    });
    console.log(`api escuchando en http://localhost:${process.env.PORT ?? 8081} (motor: ${bd.motor}, bd: ${bd.url})`);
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
