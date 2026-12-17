<script lang="ts">
	import "../app.css";
	let { data, children } = $props();
</script>

<div class="min-h-screen flex flex-col">
	<header class="bg-slate-800 text-white px-4 py-3 flex items-center gap-4 shadow">
		<a href="/" class="font-semibold text-lg tracking-tight">⚙️ Panel de administración <span class="hidden sm:inline font-normal opacity-70">· Seguridad Social</span></a>
		<div class="ml-auto flex items-center gap-3 text-sm">
			{#if data.usuario}
				<span class="opacity-80">👤 {data.usuario}</span>
				<a href="/cuentas/logout" class="underline underline-offset-2 opacity-80 hover:opacity-100">Salir</a>
			{/if}
		</div>
	</header>

	{#if data.usuario}
		<main class="flex-1 p-4 lg:p-6 max-w-6xl w-full mx-auto">
			{@render children()}
		</main>
	{:else}
		<main class="flex-1">
			{@render children()}
		</main>
	{/if}

	<footer class="text-center text-xs text-gray-400 py-4">
		Panel de administración estilo Django · Seguridad Social del municipio Puerto Padre
	</footer>
</div>
