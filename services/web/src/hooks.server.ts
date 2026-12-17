// hooks.server.ts — sesión por cookie firmada: resuelve el usuario en cada
// petición y protege todas las rutas salvo el login (port de sesion.go).

import { redirect, type Handle } from "@sveltejs/kit";
import { COOKIE_SESION, obtenerNucleo } from "$lib/server/nucleo";

export const handle: Handle = async ({ event, resolve }) => {
  const { auth } = await obtenerNucleo();
  event.locals.usuario = null;
  const cookie = event.cookies.get(COOKIE_SESION);
  if (cookie) {
    try {
      event.locals.usuario = await auth.usuarioDeSesion(cookie);
    } catch {
      event.locals.usuario = null;
    }
  }
  const ruta = event.url.pathname;
  if (!event.locals.usuario && !ruta.startsWith("/cuentas/login")) {
    throw redirect(302, `/cuentas/login?next=${encodeURIComponent(ruta)}`);
  }
  return resolve(event);
};
