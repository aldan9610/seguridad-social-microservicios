// +server.ts — cierre de sesión (port de rutas_cuentas.go /cuentas/logout).
import { redirect } from "@sveltejs/kit";
import { COOKIE_SESION } from "$lib/server/nucleo.js";
import type { RequestHandler } from "./$types.js";

export const GET: RequestHandler = async ({ cookies }) => {
	cookies.delete(COOKIE_SESION, { path: "/" });
	throw redirect(302, "/cuentas/login");
};
