<script lang="ts">
	import Button from '$lib/components/primitives/Button.svelte';
	import { workspaceState } from '$lib/states/workspace.svelte';
	import { apiRequest } from '$lib/utils/api';
	import type { SchemaTableListResponse } from '$lib/types/schema';

	let { token }: { token: string } = $props();
	let schema = $state<SchemaTableListResponse | null>(null);
	let loading = $state(false);

	async function loadSchema() {
		if (!workspaceState.currentConnectionId) return;
		loading = true;
		const { data } = await apiRequest<SchemaTableListResponse>(
			`/schema/${workspaceState.currentConnectionId}/tables`,
			{ token }
		);
		schema = data;
		loading = false;
	}
</script>

<section class="card p-4">
	<div class="mb-3 flex items-center justify-between">
		<h2 class="m-0">Schema Explorer</h2>
		<Button onclick={loadSchema} disabled={loading}>{loading ? 'Loading…' : 'Load tables'}</Button>
	</div>
	{#if schema}
		<table class="data-table">
			<thead>
				<tr><th>Name</th><th>Kind</th><th>Columns</th><th>Rows (est)</th></tr>
			</thead>
			<tbody>
				{#each schema.tables as table (table.name)}
					<tr>
						<td>{table.name}</td>
						<td>{table.kind}</td>
						<td>{table.column_count}</td>
						<td>{table.row_count_estimate}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>
