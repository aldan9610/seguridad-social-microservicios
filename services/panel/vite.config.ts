import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	ssr: {
		// módulos sensibles externos: se comportan como require() de Node
		external: ["@libsql/client", "bcryptjs", "jose"]
	}
});
