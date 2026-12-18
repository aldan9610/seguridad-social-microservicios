// +page.server.ts — changelist de un modelo (búsqueda, filtros, orden,
// paginación) con control de permisos por rol.
import { error } from "@sveltejs/kit";
import { obtenerNucleo } from "$lib/server/nucleo.js";
import { changelist } from "$lib/server/datos.js";
import type { PageServerLoad } from "./$types.js";

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const { svc } = await obtenerNucleo();
	let mod;
	try {
		mod = svc.modelo(params.modelo!);
	} catch {
		throw error(404, "Modelo desconocido");
	}
	const perm = await svc.permisoPara(locals.usuario, mod.key);
	if (!perm.ver) throw error(403, `No tiene permiso de lectura sobre «${mod.namePlural}»`);
	return { lista: await changelist(svc, mod, url, perm) };
};
