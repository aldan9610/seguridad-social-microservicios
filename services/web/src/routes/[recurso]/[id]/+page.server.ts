// +page.server.ts — ficha de detalle de un registro.
import { error } from "@sveltejs/kit";
import { obtenerNucleo } from "$lib/server/nucleo.js";
import { datosDetalle } from "$lib/server/datos.js";
import type { PageServerLoad } from "./$types.js";

export const load: PageServerLoad = async ({ params }) => {
	const { svc } = await obtenerNucleo();
	let mod;
	try {
		mod = svc.modelo(params.recurso!);
	} catch {
		throw error(404, "Sección no encontrada");
	}
	if (mod.interno) throw error(404, "Sección no encontrada");
	const id = Number(params.id);
	if (!Number.isFinite(id) || id <= 0) throw error(400, "Identificador inválido");
	const campos = await datosDetalle(svc, mod, id);
	if (!campos) throw error(404, "Registro no encontrado");
	return {
		modelo: { key: mod.key, nombre: mod.name, plural: mod.namePlural, icono: mod.icono },
		id,
		campos
	};
};
