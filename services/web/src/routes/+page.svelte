<script lang="ts">
	let { data } = $props();
	const d = $derived(data.dashboard);
	const maxTipo = $derived(Math.max(1, ...d.porTipo.map((t) => t.cantidad)));
</script>

<svelte:head><title>Panel municipal — Seguridad Social</title></svelte:head>

<h1 class="text-2xl font-semibold mb-1">Panel municipal</h1>
<p class="text-gray-600 mb-6 text-sm">Resumen general del sistema de Seguridad Social del municipio.</p>

<div class="grid grid-cols-2 md:grid-cols-3 gap-3 mb-8">
	{#each d.kpis as k (k.clave)}
		<a href="/{k.clave}" class="rounded-lg bg-white border p-4 hover:border-emerald-500 hover:shadow-sm transition">
			<div class="text-2xl" aria-hidden="true">{k.icono}</div>
			<div class="text-3xl font-semibold mt-1">{k.valor}</div>
			<div class="text-sm text-gray-600">{k.etiqueta}</div>
		</a>
	{/each}
</div>

<div class="grid md:grid-cols-2 gap-6">
	<section class="rounded-lg bg-white border p-4">
		<h2 class="font-semibold mb-3">💰 Prestaciones por tipo</h2>
		{#if d.porTipo.length === 0}
			<p class="text-sm text-gray-500">Sin prestaciones registradas.</p>
		{:else}
			<ul class="space-y-2">
				{#each d.porTipo as t (t.tipo)}
					<li>
						<div class="flex justify-between text-sm mb-0.5">
							<span>{t.tipo} <span class="text-gray-500">({t.cantidad})</span></span>
							<span class="tabular-nums">${t.total.toLocaleString("es-CU", { minimumFractionDigits: 2 })}</span>
						</div>
						<div class="h-2 bg-gray-100 rounded overflow-hidden">
							<div class="h-full bg-[#2f6f4f]" style="width: {Math.round((t.cantidad / maxTipo) * 100)}%"></div>
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="rounded-lg bg-white border p-4">
		<h2 class="font-semibold mb-3">📋 Situaciones SAF abiertas</h2>
		{#if d.abiertas.length === 0}
			<p class="text-sm text-gray-500">Ninguna situación abierta. 🎉</p>
		{:else}
			<ul class="divide-y text-sm">
				{#each d.abiertas.slice(0, 8) as s (s.titulo)}
					<li class="py-2 flex justify-between gap-2">
						<a class="hover:underline text-[#2f6f4f]" href="/situaciones_saf">{s.titulo}</a>
						<span class="text-xs rounded-full bg-gray-100 px-2 py-0.5 whitespace-nowrap">{s.prioridadLabel}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="rounded-lg bg-white border p-4">
		<h2 class="font-semibold mb-3">🩺 Inventario con stock bajo</h2>
		{#if d.stockBajo.length === 0}
			<p class="text-sm text-gray-500">Todo el inventario por encima del mínimo.</p>
		{:else}
			<ul class="divide-y text-sm">
				{#each d.stockBajo.slice(0, 8) as i (i.nombre)}
					<li class="py-2 flex justify-between">
						<a class="hover:underline text-[#2f6f4f]" href="/items_inventario">{i.nombre}</a>
						<span class="tabular-nums {i.cantidad <= 0 ? 'text-rose-600 font-semibold' : 'text-amber-600'}">
							{i.cantidad} / mín. {i.minimo}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="rounded-lg bg-white border p-4">
		<h2 class="font-semibold mb-3">📅 Agenda pendiente</h2>
		{#if d.pendientes.length === 0}
			<p class="text-sm text-gray-500">Ningún compromiso pendiente.</p>
		{:else}
			<ul class="divide-y text-sm">
				{#each d.pendientes.slice(0, 8) as e (e.titulo + e.fecha)}
					<li class="py-2 flex justify-between gap-2">
						<span><span class="text-gray-500 tabular-nums mr-2">{e.fecha}</span>{e.titulo}</span>
						<span class="text-xs text-gray-500 whitespace-nowrap">{e.tipo}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>
