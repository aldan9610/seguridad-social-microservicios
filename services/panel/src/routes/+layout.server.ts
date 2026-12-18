// +layout.server.ts — usuario del panel para el marco.
import type { LayoutServerLoad } from "./$types.js";
import { puedeAccederPanel } from "$nucleo";

export const load: LayoutServerLoad = async ({ locals }) => {
	const u = locals.usuario;
	return {
		usuario: u && puedeAccederPanel(u) ? String(u["username"]) : null
	};
};
