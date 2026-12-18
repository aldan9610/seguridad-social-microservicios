// ver-usuarios.ts — inspección rápida de la BD de desarrollo de la web
import { abrirNucleo } from "@seguridad-social/nucleo";

const url = process.env.DATABASE_URL ?? "/tmp/web-dev.db";
const n = await abrirNucleo({ url });
const r = await n.bd.ejecutar(
	"SELECT id, username, rol, is_active, substr(password,1,10) AS hash, date_joined FROM usuarios",
);
console.log("usuarios:", JSON.stringify(r.filas, null, 2));
await n.orm.close(true);
