// server.ts — entrada para Vercel (preset Bun): Bun.serve() se llama una vez
// al cargar el módulo. Sin migraciones ni semillas al arranque.

import { prepararMcp } from "./src/arranque.js";

const { app } = await prepararMcp({ migrarAlArrancar: false, sembrarAlArrancar: false });

Bun.serve({
  port: Number(process.env.PORT ?? 9092),
  fetch(req) {
    return app.fetch(req);
  },
});
