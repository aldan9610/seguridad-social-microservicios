// +page.server.ts — índice del panel (home del admin de Django): modelos por
// app con conteos y accesos agregar/modificar según permisos.
import type { PageServerLoad } from "./$types.js";
import { obtenerNucleo } from "$lib/server/nucleo.js";
import { indicePanel } from "$lib/server/datos.js";

export const load: PageServerLoad = async ({ locals }) => {
	const { svc } = await obtenerNucleo();
	return { grupos: await indicePanel(svc, locals.usuario!) };
};
