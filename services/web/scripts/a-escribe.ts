// a-escribe.ts — escribe una tabla con libsql file: (proceso 1)
import { abrirBD } from "@seguridad-social/nucleo";

const bd = await abrirBD({ url: "/tmp/x-libsql.db" });
await bd.ejecutar("CREATE TABLE IF NOT EXISTS prueba (id INTEGER PRIMARY KEY, v TEXT)");
await bd.ejecutar("INSERT INTO prueba (v) VALUES (?)", ["desde-A"]);
const r = await bd.ejecutar("SELECT * FROM prueba");
console.log("A lee tras escribir:", JSON.stringify(r.filas));
await bd.cerrar();
