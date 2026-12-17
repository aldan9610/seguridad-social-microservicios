import adapter from "@sveltejs/adapter-vercel";

/** @type {import('@sveltejs/kit').Config} */
const config = {
	kit: {
		adapter: adapter({ runtime: "nodejs22.x" }),
		alias: {
			$nucleo: "../../packages/nucleo/src/index.ts"
		}
	}
};

export default config;
