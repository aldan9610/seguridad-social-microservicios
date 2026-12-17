<script lang="ts">
	let { data } = $props();
	const d = $derived(data);
</script>

<svelte:head><title>{d.modelo.nombre} #{d.id} — Seguridad Social</title></svelte:head>

<p class="text-sm mb-2">
	<a class="text-[#2f6f4f] hover:underline" href="/{d.modelo.key}">← <span class="capitalize">{d.modelo.plural}</span></a>
</p>

<h1 class="text-2xl font-semibold mb-4">
	<span aria-hidden="true">{d.modelo.icono}</span>
	<span class="capitalize">{d.modelo.nombre}</span>
	<span class="text-gray-400 font-normal">#<span class="tabular-nums">{d.id}</span></span>
</h1>

<div class="rounded-lg bg-white border overflow-hidden max-w-2xl">
	<dl class="divide-y">
		{#each d.campos as c (c.nombre)}
			<div class="px-4 py-2.5 flex flex-wrap gap-x-4 gap-y-1">
				<dt class="text-sm text-gray-500 w-56 shrink-0">{c.etiqueta}</dt>
				<dd class="text-sm font-medium break-all">
					{#if c.esBool}
						{c.bool ? "✔ Sí" : "✘ No"}
					{:else}
						{c.valor === "" ? "—" : c.valor}
					{/if}
				</dd>
			</div>
		{/each}
	</dl>
</div>
