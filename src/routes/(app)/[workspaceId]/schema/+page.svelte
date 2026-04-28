<script lang="ts">
	import SchemaExplorer from '$lib/components/domains/schema/SchemaExplorer.svelte';
	let { data } = $props();
</script>

<h1>Schema Editor</h1>
<p class="mb-4 text-sm">Load schema metadata for the selected connection and inspect table structure.</p>
<SchemaExplorer token={data.accessToken} />
