<script lang="ts">
	import type { CampoForm } from "$lib/server/datos.js";

	let {
		campos,
		errores = []
	}: { campos: CampoForm[]; errores?: string[] } = $props();

	function errorDe(c: CampoForm): string | undefined {
		return errores.find((e) => e.startsWith(c.etiqueta + ":"));
	}
</script>

<div class="space-y-4">
	{#each campos as c (c.nombre)}
		<label class="block">
			<span class="text-sm text-gray-700 font-medium">
				{c.etiqueta}{#if c.requerido}<span class="text-rose-600"> *</span>{/if}
			</span>
			{#if errorDe(c)}
				<span class="block text-xs text-rose-600 mt-0.5">{errorDe(c)}</span>
			{/if}

			{#if c.tipo === "textarea"}
				<textarea
					name={c.nombre}
					rows="4"
					class="mt-1 w-full rounded border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400 {errorDe(c) ? 'border-rose-400' : ''}"
				>{c.valor}</textarea>
			{:else if c.tipo === "bool"}
				<span class="mt-1 flex items-center gap-2">
					<input type="hidden" name={c.nombre} value="false" />
					<input
						type="checkbox"
						name={c.nombre}
						value="true"
						checked={c.bool === true}
						class="h-4 w-4 rounded border-gray-300"
					/>
					<span class="text-sm text-gray-600">sí</span>
				</span>
			{:else if c.tipo === "choice" || c.tipo === "fk"}
				<select
					name={c.nombre}
					class="mt-1 w-full rounded border px-3 py-2 text-sm bg-white {errorDe(c) ? 'border-rose-400' : ''}"
				>
					<option value="" selected={c.valor === ""}>— (vacío)</option>
					{#each c.opciones ?? [] as op (op.value)}
						<option value={op.value} selected={c.valor === op.value}>{op.label}</option>
					{/each}
				</select>
			{:else if c.tipo === "password"}
				<input
					type="password"
					name={c.nombre}
					value={c.valor}
					autocomplete="new-password"
					class="mt-1 w-full rounded border px-3 py-2 text-sm {errorDe(c) ? 'border-rose-400' : ''}"
				/>
			{:else if c.tipo === "int" || c.tipo === "dec"}
				<input
					type="number"
					step={c.tipo === "dec" ? "0.01" : "1"}
					name={c.nombre}
					value={c.valor}
					class="mt-1 w-full rounded border px-3 py-2 text-sm {errorDe(c) ? 'border-rose-400' : ''}"
				/>
			{:else if c.tipo === "date"}
				<input
					type="date"
					name={c.nombre}
					value={c.valor}
					class="mt-1 w-full rounded border px-3 py-2 text-sm {errorDe(c) ? 'border-rose-400' : ''}"
				/>
			{:else if c.tipo === "time"}
				<input
					type="time"
					name={c.nombre}
					value={c.valor}
					class="mt-1 w-full rounded border px-3 py-2 text-sm {errorDe(c) ? 'border-rose-400' : ''}"
				/>
			{:else if c.tipo === "email"}
				<input
					type="email"
					name={c.nombre}
					value={c.valor}
					class="mt-1 w-full rounded border px-3 py-2 text-sm {errorDe(c) ? 'border-rose-400' : ''}"
				/>
			{:else}
				<input
					type="text"
					name={c.nombre}
					value={c.valor}
					maxlength={c.maxLen}
					class="mt-1 w-full rounded border px-3 py-2 text-sm {errorDe(c) ? 'border-rose-400' : ''}"
				/>
			{/if}
			{#if c.ayuda}
				<span class="block text-xs text-gray-500 mt-0.5">{c.ayuda}</span>
			{/if}
		</label>
	{/each}
</div>
