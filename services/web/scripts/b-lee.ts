// b-lee.ts — lee la tabla en un proceso independiente (proceso 2)
import { abrirBD } from "@seguridad-social/nucleo";

const bd = await abrirBD({ url: "/tmp/x-libsql.db" });
const r = await bd.ejecutar("SELECT * FROM prueba");
console.log("B lee en proceso aparte:", JSON.stringify(r.filas));
await bd.cerrar();
