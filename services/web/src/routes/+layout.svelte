<script lang="ts">
	import "../app.css";
	let { data, children } = $props();
</script>

<div class="min-h-screen flex flex-col">
	<header class="bg-[#2f6f4f] text-white px-4 py-3 flex items-center gap-4 shadow">
		<a href="/" class="font-semibold text-lg tracking-tight">🧾 Seguridad Social <span class="hidden sm:inline font-normal opacity-80">· Puerto Padre</span></a>
		<div class="ml-auto flex items-center gap-3 text-sm">
			{#if data.usuario}
				<span class="opacity-90">👤 {data.usuario}</span>
				<a href="/cuentas/logout" class="underline underline-offset-2 opacity-90 hover:opacity-100">Salir</a>
			{/if}
		</div>
	</header>

	{#if data.usuario}
		<div class="flex flex-1 flex-col lg:flex-row">
			<aside class="lg:w-60 shrink-0 border-r bg-white lg:min-h-[calc(100vh-3.5rem)] p-3">
				<nav class="space-y-4">
					{#each data.menu as grupo (grupo.app)}
						<div>
							<p class="text-xs font-semibold uppercase tracking-wide text-gray-500 px-2 mb-1">{grupo.titulo}</p>
							<ul class="space-y-0.5">
								{#each grupo.modelos as m (m.key)}
									<li>
										<a class="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-emerald-50 text-gray-700" href="/{m.key}">
											<span aria-hidden="true">{m.icono}</span>
											<span class="capitalize">{m.plural}</span>
										</a>
									</li>
								{/each}
							</ul>
						</div>
					{/each}
					<div>
						<p class="text-xs font-semibold uppercase tracking-wide text-gray-500 px-2 mb-1">Territorio</p>
						<a class="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-emerald-50 text-gray-700" href="/mapa">
							<span aria-hidden="true">🗺️</span> Mapa de asistenciados
						</a>
					</div>
				</nav>
			</aside>

			<main class="flex-1 p-4 lg:p-6 max-w-full overflow-x-hidden">
				{@render children()}
			</main>
		</div>
	{:else}
		<main class="flex-1">
			{@render children()}
		</main>
	{/if}
</div>
