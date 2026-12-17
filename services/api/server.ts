// server.ts — entrada para Vercel (preset Bun): Bun.serve() se llama una vez
// al cargar el módulo y Vercel enruta las peticiones hacia él. Sin migraciones
// ni semillas al arranque (las gestiona el CLI o se aplican por `bun run
// main.ts migrar` contra la BD de Turso).

import { prepararApi } from "./src/arranque.js";

const { app } = await prepararApi({ migrarAlArrancar: false, sembrarAlArrancar: false });

Bun.serve({
  port: Number(process.env.PORT ?? 8081),
  fetch(req) {
    return app.fetch(req);
  },
});
