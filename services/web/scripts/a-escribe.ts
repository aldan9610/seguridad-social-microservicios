// a-escribe.ts — escribe una tabla con MikroORM/libsql file: (proceso 1)
import { abrirNucleo } from "@seguridad-social/nucleo";

const n = await abrirNucleo({ url: "/tmp/x-libsql.db" });
await n.bd.ejecutar("CREATE TABLE IF NOT EXISTS prueba (id INTEGER PRIMARY KEY, v TEXT)");
await n.bd.ejecutar("INSERT INTO prueba (v) VALUES (?)", ["desde-A"]);
const r = await n.bd.ejecutar("SELECT * FROM prueba");
console.log("A lee tras escribir:", JSON.stringify(r.filas));
await n.orm.close(true);
