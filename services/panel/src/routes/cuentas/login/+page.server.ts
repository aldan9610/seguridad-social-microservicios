// +page.server.ts — login del panel con cookie de sesión firmada.
import { fail, redirect } from "@sveltejs/kit";
import { puedeAccederPanel } from "$nucleo";
import { COOKIE_SESION, obtenerNucleo } from "$lib/server/nucleo.js";
import type { Actions, PageServerLoad } from "./$types.js";

export const load: PageServerLoad = async ({ url }) => {
	return { next: url.searchParams.get("next") ?? "/", denegado: url.searchParams.get("denegado") === "1" };
};

export const actions: Actions = {
	default: async ({ request, cookies }) => {
		const form = await request.formData();
		const username = String(form.get("username") ?? "");
		const password = String(form.get("password") ?? "");
		const next = String(form.get("next") ?? "/");
		if (username === "" || password === "") {
			return fail(400, { error: "Indique usuario y contraseña.", username, next });
		}
		const { auth } = await obtenerNucleo();
		let u;
		try {
			u = await auth.autenticar(username, password);
		} catch {
			return fail(401, { error: "Credenciales inválidas o usuario inactivo.", username, next });
		}
		if (!puedeAccederPanel(u)) {
			return fail(403, { error: "Su cuenta no tiene acceso al panel de administración.", username, next });
		}
		cookies.set(COOKIE_SESION, auth.firmarSesion(Number(u["id"])), {
			path: "/",
			httpOnly: true,
			sameSite: "lax",
			maxAge: 12 * 3600
		});
		const destino = next.startsWith("/") && !next.startsWith("//") ? next : "/";
		throw redirect(302, destino);
	}
};
