// +page.server.ts — alta de un registro: formulario generado desde los
// metadatos, validación del nucleo y auditoría con el actor de sesión.
import { error, fail, redirect } from "@sveltejs/kit";
import { camposEditables, type Rec } from "$nucleo";
import { obtenerNucleo } from "$lib/server/nucleo.js";
import { formularioDe } from "$lib/server/datos.js";
import type { Actions, PageServerLoad } from "./$types.js";

export const load: PageServerLoad = async ({ params, locals }) => {
	const { svc } = await obtenerNucleo();
	let mod;
	try {
		mod = svc.modelo(params.modelo!);
	} catch {
		throw error(404, "Modelo desconocido");
	}
	const perm = await svc.permisoPara(locals.usuario, mod.key);
	if (!perm.ver) throw error(403, `No tiene permiso de lectura sobre «${mod.namePlural}»`);
	if (mod.soloLectura || !perm.crear) {
		throw error(403, `No tiene permiso de creación sobre «${mod.namePlural}»`);
	}
	return {
		modelo: { key: mod.key, nombre: mod.name, plural: mod.namePlural, icono: mod.icono },
		campos: await formularioDe(svc, mod, null, null)
	};
};

export const actions: Actions = {
	default: async ({ params, request, locals }) => {
		const { svc } = await obtenerNucleo();
		let mod;
		try {
			mod = svc.modelo(params.modelo!);
		} catch {
			throw error(404, "Modelo desconocido");
		}
		const perm = await svc.permisoPara(locals.usuario, mod.key);
		if (mod.soloLectura || !perm.crear) {
			throw error(403, `No tiene permiso de creación sobre «${mod.namePlural}»`);
		}
		const form = await request.formData();
		const valores: Rec = {};
		for (const f of camposEditables(mod)) {
			if (f.type === "bool") {
				// hidden "false" + checkbox "true": gana el último valor enviado
				const vals = form.getAll(f.name);
				valores[f.name] = (vals[vals.length - 1] ?? "false") === "true";
			} else if (form.has(f.name)) {
				valores[f.name] = String(form.get(f.name) ?? "");
			}
		}
		const opc = { actor: { id: Number(locals.usuario!["id"]), username: String(locals.usuario!["username"]) } };
		const { id, errores } = await svc.crear(opc, mod.key, valores);
		if (errores.length > 0) {
			return fail(422, {
				errores,
				campos: await formularioDe(svc, mod, null, valores)
			});
		}
		throw redirect(302, `/${mod.key}/${id}`);
	}
};
