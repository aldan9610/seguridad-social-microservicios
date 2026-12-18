// app.d.ts — tipos globales de SvelteKit: el usuario de sesión en locals.
import type { Rec } from "$nucleo";

declare global {
	namespace App {
		interface Locals {
			usuario: Rec | null;
		}
	}
}

export {};
