import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	ssr: {
		// los módulos sensibles van externos: se comportan como require() de
		// Node en runtime (bcryptjs/jose rompen si se empaquetan)
		external: ["@libsql/client", "bcryptjs", "jose"]
	}
});
