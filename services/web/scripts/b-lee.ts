// b-lee.ts — lee la tabla en un proceso independiente (proceso 2)
import { abrirNucleo } from "@seguridad-social/nucleo";

const n = await abrirNucleo({ url: "/tmp/x-libsql.db" });
const r = await n.bd.ejecutar("SELECT * FROM prueba");
console.log("B lee en proceso aparte:", JSON.stringify(r.filas));
await n.orm.close(true);
