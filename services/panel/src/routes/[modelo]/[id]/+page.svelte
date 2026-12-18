<script lang="ts">
	import Formulario from "$lib/components/Formulario.svelte";
	let { data, form } = $props();
	const d = $derived(data);
	const campos = $derived(form?.campos ?? d.campos);
	const errores = $derived(form?.errores ?? []);

	const accionTexto: Record<string, string> = { "1": "Añadido", "2": "Modificado", "3": "Eliminado" };
</script>

<svelte:head><title>{d.modelo.nombre} #{d.id} — Panel</title></svelte:head>

<p class="text-sm mb-2">
	<a class="text-slate-600 hover:underline" href="/{d.modelo.key}">← <span class="capitalize">{d.modelo.plural}</span></a>
</p>

<h1 class="text-2xl font-semibold mb-1">
	<span aria-hidden="true">{d.modelo.icono}</span> Cambiar <span class="capitalize">{d.modelo.nombre}</span>
	<span class="text-gray-400 font-normal">#<span class="tabular-nums">{d.id}</span></span>
</h1>

{#if errores.length > 0}
	<div class="my-4 rounded border border-rose-200 bg-rose-50 text-rose-700 text-sm px-3 py-2">
		<strong>Corrija los errores:</strong>
		<ul class="list-disc ml-5 mt-1">
			{#each errores as e (e)}<li>{e}</li>{/each}
		</ul>
	</div>
{/if}

{#if d.puedeEditar}
	<form method="POST" action="?/cambiar" class="max-w-2xl rounded-lg bg-white border p-4 my-4">
		<Formulario {campos} {errores} />
		<div class="mt-4 flex gap-2">
			<button type="submit" class="rounded bg-emerald-700 text-white px-4 py-2 text-sm font-medium hover:bg-emerald-800">
				Guardar cambios
			</button>
			<a href="/{d.modelo.key}" class="rounded border px-4 py-2 text-sm">Volver</a>
		</div>
	</form>

	{#if d.puedeEliminar}
		<form
			method="POST"
			action="?/eliminar"
			class="max-w-2xl rounded-lg border border-rose-200 bg-rose-50 p-4 my-4"
			onsubmit={(e) => {
				if (!confirm("¿Eliminar definitivamente este registro?")) e.preventDefault();
			}}
		>
			<h2 class="text-sm font-semibold text-rose-700 mb-1">Zona de eliminación</h2>
			<p class="text-xs text-rose-600 mb-3">
				Elimina el registro resolviendo dependencias como Django (PROTECT/CASCADE/SET_NULL). La acción queda en el historial.
			</p>
			<button type="submit" class="rounded bg-rose-600 text-white px-4 py-2 text-sm font-medium hover:bg-rose-700">
				Eliminar
			</button>
		</form>
	{/if}
{:else}
	<div class="max-w-2xl rounded-lg bg-white border p-4 my-4">
		<p class="text-sm text-gray-600">Este modelo es de solo lectura: los registros los escribe el sistema.</p>
		<dl class="mt-3 divide-y">
			{#each campos as c (c.nombre)}
				<div class="py-2 flex justify-between gap-4 text-sm">
					<dt class="text-gray-500">{c.etiqueta}</dt>
					<dd class="font-medium">{c.tipo === "bool" ? (c.bool ? "✔" : "✘") : c.valor === "" ? "—" : c.valor}</dd>
				</div>
			{/each}
		</dl>
	</div>
{/if}

<section class="max-w-2xl mt-6">
	<h2 class="text-lg font-semibold mb-2">Historial de cambios</h2>
	{#if d.historial.length === 0}
		<p class="text-sm text-gray-500">Sin movimientos registrados.</p>
	{:else}
		<ul class="rounded-lg bg-white border divide-y text-sm">
			{#each d.historial as h (h["id"])}
				<li class="px-3 py-2 flex flex-wrap gap-x-3 gap-y-1 items-baseline">
					<span class="text-xs text-gray-500 tabular-nums">{h["creado_en"]}</span>
					<span class="font-medium">{accionTexto[String(h["accion"])] ?? h["accion"]}</span>
					<span class="text-gray-600">por {h["usuario_nombre"]}</span>
					{#if h["mensaje"]}<span class="text-gray-500 text-xs">{h["mensaje"]}</span>{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
