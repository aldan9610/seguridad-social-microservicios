// app.d.ts — tipos globales del panel: usuario de sesión + permisos del modelo.
import type { Rec } from "$nucleo";

declare global {
	namespace App {
		interface Locals {
			usuario: Rec | null;
		}
	}
}

export {};
