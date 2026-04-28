<script lang="ts">
	import QueryWorkbench from '$lib/components/domains/query/QueryWorkbench.svelte';
	let { data } = $props();
</script>

<h1>Query Studio</h1>
<p class="mb-4 text-sm">Run SQL against your selected connection with instant result preview.</p>
<QueryWorkbench token={data.accessToken} />
