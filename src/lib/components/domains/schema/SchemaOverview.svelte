<script lang="ts">
	import type { SchemaTableListResponse } from '$lib/types/schema';
	let { data }: { data: SchemaTableListResponse } = $props();
</script>

<section class="card p-4">
	<h3 class="m-0">Schema Tables</h3>
	<p class="mt-1 text-sm">Version-hash aware table catalog for optimistic schema UI.</p>
	<table class="data-table mt-3">
		<thead><tr><th>Table</th><th>Kind</th><th>Columns</th></tr></thead>
		<tbody>
			{#each data.tables as table (table.name)}
				<tr><td>{table.name}</td><td>{table.kind}</td><td>{table.column_count}</td></tr>
			{/each}
		</tbody>
	</table>
</section>
