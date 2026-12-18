<script lang="ts">
	let { data } = $props();
	const g = $derived(data.grupos);
</script>

<svelte:head><title>Índice del panel — Seguridad Social</title></svelte:head>

<h1 class="text-2xl font-semibold mb-1">Administración del sistema</h1>
<p class="text-sm text-gray-600 mb-6">Alta, cambio y baja de todos los modelos con historial de cambios.</p>

<div class="space-y-6">
	{#each g as grupo (grupo.app)}
		<section class="rounded-lg bg-white border overflow-hidden">
			<h2 class="bg-slate-50 border-b px-4 py-2.5 font-semibold text-slate-700">{grupo.titulo}</h2>
			<table class="w-full text-sm">
				<tbody>
					{#each grupo.modelos as m (m.key)}
						<tr class="border-t first:border-t-0 hover:bg-slate-50/60">
							<td class="px-4 py-2.5">
								<a class="font-medium text-slate-800 hover:underline" href="/{m.key}">
									<span aria-hidden="true">{m.icono}</span> <span class="capitalize">{m.plural}</span>
								</a>
							</td>
							<td class="px-4 py-2.5 text-gray-500 tabular-nums">{m.total}</td>
							<td class="px-4 py-2.5 text-right">
								{#if m.soloLectura}
									<span class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">solo lectura</span>
								{:else if m.agregar}
									<a class="text-xs text-emerald-700 hover:underline font-medium" href="/{m.key}/agregar">＋ Agregar</a>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/each}
</div>
