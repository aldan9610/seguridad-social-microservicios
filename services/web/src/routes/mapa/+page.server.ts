// +page.server.ts — mapa territorial de asistenciados (port de datos_mapa.go).
import { obtenerNucleo } from "$lib/server/nucleo.js";
import { datosMapa } from "$lib/server/datos.js";
import type { PageServerLoad } from "./$types.js";

export const load: PageServerLoad = async () => {
	const { svc } = await obtenerNucleo();
	return { mapa: await datosMapa(svc) };
};
