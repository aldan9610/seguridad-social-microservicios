<script lang="ts">
	import { onMount } from "svelte";
	import "leaflet/dist/leaflet.css";
	let { data } = $props();

	let contenedor: HTMLDivElement | undefined = $state();

	onMount(async () => {
		if (!contenedor) return;
		const L = await import("leaflet");
		// Puerto Padre, Las Tunas, Cuba
		const mapa = L.map(contenedor).setView([21.2419, -76.2871], 12);
		L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
			attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
			maxZoom: 18
		}).addTo(mapa);

		let puestos = 0;
		for (const p of data.mapa.puntos) {
			if (p.lat === null || p.lon === null) continue;
			L.circleMarker([p.lat, p.lon], {
				radius: 8,
				color: p.color,
				fillColor: p.color,
				fillOpacity: 0.75,
				weight: 1
			})
				.addTo(mapa)
				.bindPopup(`<strong>${p.nombre}</strong><br>${p.consejo}<br>Prioridad ${p.prioridad}`);
			puestos++;
		}
		if (puestos > 0) {
			mapa.fitBounds(
				data.mapa.puntos
					.filter((p) => p.lat !== null && p.lon !== null)
					.map((p) => [p.lat as number, p.lon as number])
			);
		}
		return () => mapa.remove();
	});
</script>

<svelte:head><title>Mapa de asistenciados — Seguridad Social</title></svelte:head>

<h1 class="text-2xl font-semibold mb-1">🗺️ Mapa de asistenciados</h1>
<p class="text-sm text-gray-600 mb-4">
	{data.mapa.total} ubicación(es) registrada(s) · colores por prioridad:
	<span class="text-rose-600 font-semibold">alta</span> ·
	<span class="text-amber-600 font-semibold">media</span> ·
	<span class="text-emerald-600 font-semibold">baja</span>
</p>

<div bind:this={contenedor} class="w-full h-[60vh] min-h-80 rounded-lg border bg-white z-0"></div>

<p class="text-xs text-gray-500 mt-2">
	<a class="hover:underline text-[#2f6f4f]" href="/ubicaciones_asistenciado">Ver el listado completo →</a>
</p>
