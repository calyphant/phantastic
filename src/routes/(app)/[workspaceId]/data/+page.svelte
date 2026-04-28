<script lang="ts">
	import TableBrowser from '$lib/components/domains/tables/TableBrowser.svelte';
	let { data } = $props();
</script>

<h1>Data Browser</h1>
<p class="mb-4 text-sm">Inspect tables and preview rows with live connection switching.</p>
<TableBrowser token={data.accessToken} />
