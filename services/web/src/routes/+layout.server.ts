// +layout.server.ts — usuario de sesión y menú público agrupado por app.
import type { LayoutServerLoad } from "./$types.js";
import { obtenerNucleo } from "$lib/server/nucleo.js";
import { menuPublico, usuarioNombre } from "$lib/server/datos.js";

export const load: LayoutServerLoad = async ({ locals }) => {
	const { svc } = await obtenerNucleo();
	return {
		usuario: locals.usuario ? usuarioNombre(locals.usuario) : null,
		menu: menuPublico(svc)
	};
};
