<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head><title>Entrar al panel — Seguridad Social</title></svelte:head>

<div class="min-h-screen flex items-center justify-center p-4">
	<div class="w-full max-w-sm rounded-xl bg-white border shadow-sm p-6">
		<h1 class="text-xl font-semibold text-slate-800 mb-1">⚙️ Panel de administración</h1>
		<p class="text-sm text-gray-600 mb-5">Personal autorizado únicamente</p>

		{#if form?.error}
			<p class="mb-4 rounded border border-rose-200 bg-rose-50 text-rose-700 text-sm px-3 py-2">{form.error}</p>
		{:else if data.denegado}
			<p class="mb-4 rounded border border-amber-200 bg-amber-50 text-amber-800 text-sm px-3 py-2">
				Esa cuenta no tiene acceso al panel.
			</p>
		{/if}

		<form method="POST" class="space-y-4">
			<input type="hidden" name="next" value={form?.next ?? data.next} />
			<label class="block text-sm">
				<span class="text-gray-700">Usuario</span>
				<input
					name="username"
					value={form?.username ?? ""}
					autocomplete="username"
					required
					class="mt-1 w-full rounded border px-3 py-2 focus:outline-none focus:ring-2 focus:ring-slate-500"
				/>
			</label>
			<label class="block text-sm">
				<span class="text-gray-700">Contraseña</span>
				<input
					type="password"
					name="password"
					autocomplete="current-password"
					required
					class="mt-1 w-full rounded border px-3 py-2 focus:outline-none focus:ring-2 focus:ring-slate-500"
				/>
			</label>
			<button
				type="submit"
				class="w-full rounded bg-slate-800 text-white py-2 font-medium hover:bg-slate-700 transition"
			>
				Entrar al panel
			</button>
		</form>
	</div>
</div>
