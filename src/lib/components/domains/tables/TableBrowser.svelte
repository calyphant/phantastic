<script lang="ts">
	import Button from '$lib/components/primitives/Button.svelte';
	import { workspaceState } from '$lib/states/workspace.svelte';
	import { apiRequest } from '$lib/utils/api';
	import type { TableListResponse, TableRowsResponse } from '$lib/types/tables';

	let { token }: { token: string } = $props();
	let tables = $state<TableListResponse['tables']>([]);
	let selectedTable = $state<string | null>(null);
	let preview = $state<TableRowsResponse | null>(null);
	let loading = $state(false);

	async function loadTables() {
		if (!workspaceState.currentConnectionId) return;
		loading = true;
		const { data } = await apiRequest<TableListResponse>(
			`/tables/${workspaceState.currentConnectionId}?schema_name=public`,
			{ token }
		);
		tables = data.tables;
		selectedTable = data.tables[0]?.table_name ?? null;
		loading = false;
		if (selectedTable) await loadRows(selectedTable);
	}

	async function loadRows(tableName: string) {
		if (!workspaceState.currentConnectionId) return;
		selectedTable = tableName;
		const { data } = await apiRequest<TableRowsResponse>(
			`/tables/${workspaceState.currentConnectionId}/${tableName}/rows/query?schema_name=public`,
			{
				method: 'POST',
				token,
				body: { filters: [], sort: [], limit: 20, offset: 0, columns: null }
			}
		);
		preview = data;
	}
</script>

<section class="grid gap-4 md:grid-cols-[280px_1fr]">
	<aside class="card p-3">
		<div class="mb-2 flex items-center justify-between">
			<h3 class="m-0">Tables</h3>
			<Button variant="secondary" size="sm" onclick={loadTables} disabled={loading}
				>{loading ? 'Loading…' : 'Refresh'}</Button
			>
		</div>
		<div class="flex flex-col gap-1">
			{#each tables as table (table.table_name)}
				<button
					type="button"
					class={`nav-item ${selectedTable === table.table_name ? 'nav-item-active' : ''}`}
					onclick={() => loadRows(table.table_name)}
				>
					{table.table_name}
				</button>
			{/each}
		</div>
	</aside>

	<section class="card p-4">
		<h3 class="m-0">{selectedTable ? `${selectedTable} preview` : 'No table selected'}</h3>
		{#if preview}
			<table class="data-table mt-3">
				<thead>
					<tr>
						{#each preview.columns as col (col)}<th>{col}</th>{/each}
					</tr>
				</thead>
				<tbody>
					{#each preview.rows as row, idx (idx)}
						<tr>
							{#each preview.columns as col (col)}
								<td>{String(row[col] ?? 'NULL')}</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
</section>
