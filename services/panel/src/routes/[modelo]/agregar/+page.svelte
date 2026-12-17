<script lang="ts">
	import Formulario from "$lib/components/Formulario.svelte";
	let { data, form } = $props();
	const d = $derived(data);
	const campos = $derived(form?.campos ?? d.campos);
	const errores = $derived(form?.errores ?? []);
</script>

<svelte:head><title>Agregar {d.modelo.nombre} — Panel</title></svelte:head>

<p class="text-sm mb-2">
	<a class="text-slate-600 hover:underline" href="/{d.modelo.key}">← <span class="capitalize">{d.modelo.plural}</span></a>
</p>

<h1 class="text-2xl font-semibold mb-1">
	<span aria-hidden="true">{d.modelo.icono}</span> Agregar <span class="capitalize">{d.modelo.nombre}</span>
</h1>

{#if errores.length > 0}
	<div class="my-4 rounded border border-rose-200 bg-rose-50 text-rose-700 text-sm px-3 py-2">
		<strong>Corrija los errores:</strong>
		<ul class="list-disc ml-5 mt-1">
			{#each errores as e (e)}<li>{e}</li>{/each}
		</ul>
	</div>
{/if}

<form method="POST" class="max-w-2xl rounded-lg bg-white border p-4 my-4">
	<Formulario {campos} {errores} />
	<div class="mt-4 flex gap-2">
		<button type="submit" class="rounded bg-emerald-700 text-white px-4 py-2 text-sm font-medium hover:bg-emerald-800">
			Guardar
		</button>
		<a href="/{d.modelo.key}" class="rounded border px-4 py-2 text-sm">Cancelar</a>
	</div>
</form>
