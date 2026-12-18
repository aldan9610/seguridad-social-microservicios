// hooks.server.ts — sesión del panel: resuelve el usuario y exige personal
// autorizado (puedeAccederPanel ≈ is_staff de Django) en todas las rutas.

import { redirect, type Handle } from "@sveltejs/kit";
import { puedeAccederPanel } from "$nucleo";
import { COOKIE_SESION, obtenerNucleo } from "$lib/server/nucleo.js";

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
  // el panel es solo para personal (equivalente a is_staff de Django)
  if (event.locals.usuario && !puedeAccederPanel(event.locals.usuario)) {
    event.locals.usuario = null;
    if (!ruta.startsWith("/cuentas/login")) {
      throw redirect(302, "/cuentas/login?denegado=1");
    }
  }
  return resolve(event);
};
