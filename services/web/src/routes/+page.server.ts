// +page.server.ts — dashboard municipal con KPIs y avisos.
import type { PageServerLoad } from "./$types.js";
import { obtenerNucleo } from "$lib/server/nucleo.js";
import { datosDashboard } from "$lib/server/datos.js";

export const load: PageServerLoad = async () => {
	const { svc } = await obtenerNucleo();
	return { dashboard: await datosDashboard(svc) };
};
