<script lang="ts">
	let { data } = $props();
	const l = $derived(data.lista);
	const base = $derived(`/${l.modelo.key}`);

	function query(extra: Record<string, string | number | undefined>): string {
		const p = new URLSearchParams();
		if (l.q) p.set("q", l.q);
		for (const [k, v] of Object.entries(l.filtrosActivos)) p.set(k, v);
		for (const [k, v] of Object.entries(extra)) {
			if (v === undefined || v === "") p.delete(k);
			else p.set(k, String(v));
		}
		const s = p.toString();
		return s === "" ? base : `${base}?${s}`;
	}
</script>

<svelte:head><title>{l.modelo.plural} — Panel</title></svelte:head>

<div class="flex items-center justify-between flex-wrap gap-2 mb-4">
	<div>
		<p class="text-xs text-gray-500 uppercase tracking-wide">Administración · <span class="capitalize">{l.modelo.plural}</span></p>
		<h1 class="text-2xl font-semibold"><span aria-hidden="true">{l.modelo.icono}</span> Seleccionar <span class="capitalize">{l.modelo.nombre}</span> para cambiar</h1>
	</div>
	{#if l.puedeAgregar}
		<a class="rounded bg-emerald-700 text-white px-3 py-2 text-sm font-medium hover:bg-emerald-800" href="{base}/agregar">＋ Agregar {l.modelo.nombre}</a>
	{/if}
</div>

<div class="flex flex-col lg:flex-row gap-6">
	<aside class="lg:w-52 shrink-0">
		<form method="get" class="mb-4 flex gap-2">
			<input
				type="search"
				name="q"
				value={l.q}
				placeholder="Buscar por {l.modelo.key}…"
				class="flex-1 rounded border px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-500"
			/>
			<button class="rounded bg-slate-800 text-white px-3 text-sm">Buscar</button>
		</form>
		{#if l.filtros.length > 0}
			<div class="rounded bg-white border p-3 space-y-3">
				<h2 class="text-xs font-semibold uppercase text-gray-500">Filtrar</h2>
				{#each l.filtros as f (f.campo)}
					<label class="block text-sm">
						<span class="text-gray-600">{f.etiqueta}</span>
						<select
							name={f.campo}
							class="mt-1 w-full rounded border px-2 py-1.5 text-sm"
							onchange={(e) => {
								const valor = (e.currentTarget as HTMLSelectElement).value;
								window.location.href = query({ [f.campo]: valor, page: undefined });
							}}
						>
							<option value="">Todos</option>
							{#if f.esBool}
								<option value="true" selected={l.filtrosActivos[f.campo] === "true"}>Sí</option>
								<option value="false" selected={l.filtrosActivos[f.campo] === "false"}>No</option>
							{:else}
								{#each f.opciones ?? [] as op (op.value)}
									<option value={op.value} selected={l.filtrosActivos[f.campo] === op.value}>{op.label}</option>
								{/each}
							{/if}
						</select>
					</label>
				{/each}
				<a class="inline-block text-xs text-gray-500 underline" href={base}>Limpiar filtros</a>
			</div>
		{/if}
	</aside>

	<div class="flex-1 min-w-0">
		<div class="rounded-lg bg-white border overflow-x-auto">
			<table class="w-full text-sm">
				<thead>
					<tr class="border-b bg-gray-50">
						{#each l.columnas as c (c.campo)}
							<th class="text-left px-3 py-2 font-medium whitespace-nowrap">
								<a href={query({ order: c.desc ? c.campo : `-${c.campo}` })} class="hover:text-emerald-700">
									{c.titulo}
									{#if c.activa}<span class="text-emerald-600">{c.desc ? "▼" : "▲"}</span>{/if}
								</a>
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each l.filas as fila (fila.id)}
						<tr class="border-b last:border-0 hover:bg-emerald-50/40">
							{#each fila.celdas as celda, i (i)}
								<td class="px-3 py-2 whitespace-nowrap">
									<a class="hover:underline text-emerald-700" href="{base}/{fila.id}">
										{#if celda.esBool}
											{celda.bool ? "✔" : "✘"}
										{:else}
											{celda.valor}
										{/if}
									</a>
								</td>
							{/each}
						</tr>
					{:else}
						<tr><td class="px-3 py-6 text-center text-gray-500" colspan={l.columnas.length}>Sin registros.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>

		{#if l.paginas.length > 1}
			<nav class="flex gap-1 mt-3 flex-wrap" aria-label="Paginación">
				{#each l.paginas as p (p)}
					<a
						href={query({ page: p })}
						class="rounded px-2.5 py-1 text-sm {p === l.pagina ? 'bg-slate-800 text-white' : 'bg-white border hover:bg-slate-50'}"
					>
						{p}
					</a>
				{/each}
			</nav>
		{/if}
		<p class="text-xs text-gray-500 mt-2">{l.total} registro(s)</p>
	</div>
</div>
