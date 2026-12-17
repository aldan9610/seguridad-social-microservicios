// +page.server.ts — cambio y baja de un registro, con historial del objeto.
import { error, fail, redirect } from "@sveltejs/kit";
import { camposEditables, type Rec } from "$nucleo";
import { obtenerNucleo } from "$lib/server/nucleo.js";
import { formularioDe, historialObjeto } from "$lib/server/datos.js";
import type { Actions, PageServerLoad } from "./$types.js";

export const load: PageServerLoad = async ({ params, locals }) => {
	const { svc } = await obtenerNucleo();
	let mod;
	try {
		mod = svc.modelo(params.modelo!);
	} catch {
		throw error(404, "Modelo desconocido");
	}
	const id = Number(params.id);
	if (!Number.isFinite(id) || id <= 0) throw error(400, "Identificador inválido");
	const perm = await svc.permisoPara(locals.usuario, mod.key);
	if (!perm.ver) throw error(403, `No tiene permiso de lectura sobre «${mod.namePlural}»`);
	const rec = await svc.obtener(mod.key, id);
	if (!rec) throw error(404, "Registro no encontrado");
	return {
		modelo: { key: mod.key, nombre: mod.name, plural: mod.namePlural, icono: mod.icono, etiqueta: rec["_label"] ?? String(id) },
		id,
		puedeEditar: !mod.soloLectura && perm.editar,
		puedeEliminar: !mod.soloLectura && perm.eliminar,
		campos: await formularioDe(svc, mod, rec, null),
		historial: await historialObjeto(svc, mod.key, id)
	};
};

export const actions: Actions = {
	cambiar: async ({ params, request, locals }) => {
		const { svc } = await obtenerNucleo();
		let mod;
		try {
			mod = svc.modelo(params.modelo!);
		} catch {
			throw error(404, "Modelo desconocido");
		}
		const id = Number(params.id);
		const perm = await svc.permisoPara(locals.usuario, mod.key);
		if (mod.soloLectura || !perm.editar) {
			throw error(403, `No tiene permiso de modificación sobre «${mod.namePlural}»`);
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
		const { errores } = await svc.actualizar(opc, mod.key, id, valores);
		if (errores.length > 0) {
			const rec = await svc.obtener(mod.key, id);
			return fail(422, {
				errores,
				campos: await formularioDe(svc, mod, rec, valores)
			});
		}
		throw redirect(302, `/${mod.key}/${id}`);
	},
	eliminar: async ({ params, locals }) => {
		const { svc } = await obtenerNucleo();
		let mod;
		try {
			mod = svc.modelo(params.modelo!);
		} catch {
			throw error(404, "Modelo desconocido");
		}
		const id = Number(params.id);
		const perm = await svc.permisoPara(locals.usuario, mod.key);
		if (mod.soloLectura || !perm.eliminar) {
			throw error(403, `No tiene permiso de eliminación sobre «${mod.namePlural}»`);
		}
		const opc = { actor: { id: Number(locals.usuario!["id"]), username: String(locals.usuario!["username"]) } };
		try {
			await svc.eliminar(opc, mod.key, id);
		} catch (e) {
			return fail(422, {
				errores: [e instanceof Error ? e.message : "no se pudo eliminar"],
				campos: await formularioDe(svc, mod, await svc.obtener(mod.key, id), null)
			});
		}
		throw redirect(302, `/${mod.key}`);
	}
};
