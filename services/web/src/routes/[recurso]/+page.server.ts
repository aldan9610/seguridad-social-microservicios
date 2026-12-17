// +page.server.ts — listado genérico de un modelo (port de rutas_listados.go).
import { error } from "@sveltejs/kit";
import { obtenerNucleo } from "$lib/server/nucleo.js";
import { datosListado } from "$lib/server/datos.js";
import type { PageServerLoad } from "./$types.js";

export const load: PageServerLoad = async ({ params, url }) => {
	const { svc } = await obtenerNucleo();
	let mod;
	try {
		mod = svc.modelo(params.recurso!);
	} catch {
		throw error(404, "Sección no encontrada");
	}
	// los modelos internos (cuentas, auditoría) no se exponen en la app pública
	if (mod.interno) throw error(404, "Sección no encontrada");
	return { lista: await datosListado(svc, mod, url) };
};
