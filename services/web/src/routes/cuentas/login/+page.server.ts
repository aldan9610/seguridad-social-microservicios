// +page.server.ts — login con cookie de sesión firmada (port de rutas_cuentas.go).
import { fail, redirect } from "@sveltejs/kit";
import { COOKIE_SESION, obtenerNucleo } from "$lib/server/nucleo.js";
import type { Actions, PageServerLoad } from "./$types.js";

export const load: PageServerLoad = async ({ url }) => {
	return { next: url.searchParams.get("next") ?? "/" };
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
		try {
			const u = await auth.autenticar(username, password);
			cookies.set(COOKIE_SESION, auth.firmarSesion(Number(u["id"])), {
				path: "/",
				httpOnly: true,
				sameSite: "lax",
				maxAge: 12 * 3600
			});
		} catch {
			return fail(401, { error: "Credenciales inválidas o usuario inactivo.", username, next });
		}
		const destino = next.startsWith("/") && !next.startsWith("//") ? next : "/";
		throw redirect(302, destino);
	}
};
