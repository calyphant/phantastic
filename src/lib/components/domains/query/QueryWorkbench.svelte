<script lang="ts">
	import Button from '$lib/components/primitives/Button.svelte';
	import { apiRequest } from '$lib/utils/api';
	import type { QueryExecuteResponse } from '$lib/types/query';
	import { workspaceState } from '$lib/states/workspace.svelte';
	import { pushToast } from '$lib/states/notifications.svelte';

	let { token }: { token: string } = $props();
	let sql = $state('SELECT NOW() AS server_time;');
	let result = $state<QueryExecuteResponse | null>(null);
	let isRunning = $state(false);

	async function runQuery() {
		if (!workspaceState.currentConnectionId) {
			pushToast({ level: 'warning', title: 'Pick a connection first' });
			return;
		}
		isRunning = true;
		try {
			const { data } = await apiRequest<QueryExecuteResponse>(
				`/query/${workspaceState.currentConnectionId}/execute`,
				{
					method: 'POST',
					body: { sql, requested_limit: 100 },
					token
				}
			);
			result = data;
			if (data.error) {
				pushToast({ level: 'error', title: 'Query failed', body: data.error });
			}
		} catch (error) {
			pushToast({ level: 'error', title: 'Network error', body: String(error) });
		} finally {
			isRunning = false;
		}
	}
</script>

<section class="card p-4">
	<div class="mb-3 flex items-center justify-between gap-3">
		<h2 class="m-0">SQL Workbench</h2>
		<Button onclick={runQuery} disabled={isRunning}>{isRunning ? 'Running…' : 'Run Query'}</Button>
	</div>
	<textarea bind:value={sql} class="input input-mono min-h-40"></textarea>

	{#if result}
		<div class="mt-4 overflow-auto">
			<div class="mb-2 flex items-center gap-3 text-xs text-text-secondary">
				<span>{result.row_count} rows</span>
				<span>{result.duration_ms} ms</span>
				{#if result.truncated}<span class="badge badge-warning">Truncated</span>{/if}
			</div>
			<table class="data-table">
				<thead>
					<tr>
						{#each result.columns as col (col)}
							<th>{col}</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each result.rows as row, idx (idx)}
						<tr>
							{#each result.columns as col (col)}
								<td>{String(row[col] ?? 'NULL')}</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>
