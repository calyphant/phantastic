<!-- src/lib/components/monitoring/TableSizeChart.svelte -->
<script lang="ts">
	import type { TableSizeStat } from '$lib/api/monitoring';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';

	interface Props {
		tables: TableSizeStat[];
		loading?: boolean;
		restricted?: boolean;
		maxRows?: number;
	}

	let { tables, loading = false, restricted = false, maxRows = 10 }: Props = $props();

	const sorted = $derived(
		[...tables]
			.sort((a, b) => b.total_bytes - a.total_bytes)
			.slice(0, maxRows)
	);

	const maxBytes = $derived(sorted[0]?.total_bytes ?? 1);

	function barWidth(bytes: number): number {
		return Math.max(2, (bytes / maxBytes) * 100);
	}

	function sizeColor(i: number): string {
		const colors = [
			'var(--brand)',
			'var(--dv-table)',
			'var(--dv-index)',
			'var(--dv-relation)',
			'var(--dv-column)',
		];
		return colors[i % colors.length];
	}
</script>

<div class="table-size-card">
	<div class="table-size-header">
		<span class="table-size-title">Table Sizes</span>
		{#if !loading && tables.length > maxRows}
			<span class="table-size-more">Top {maxRows} of {tables.length}</span>
		{/if}
	</div>

	{#if loading}
		<div class="table-size-rows">
			{#each Array(6) as _, i (i)}
				<div class="table-size-row-sk">
					<Skeleton width="90px" height="11px" />
					<Skeleton height="6px" />
					<Skeleton width="50px" height="11px" />
				</div>
			{/each}
		</div>
	{:else if restricted || tables.length === 0}
		<div class="table-size-empty">
			{restricted ? 'Stats restricted — needs pg_stat_user_tables access' : 'No table data available'}
		</div>
	{:else}
		<div class="table-size-rows">
			{#each sorted as tbl, i (tbl.table_name)}
				<div class="table-size-row" title="{tbl.table_name} — {tbl.total_size}">
					<span class="tbl-name">{tbl.table_name}</span>
					<div class="tbl-bar-wrap">
						<div
							class="tbl-bar"
							style="width: {barWidth(tbl.total_bytes)}%; background: {sizeColor(i)};"
						></div>
					</div>
					<span class="tbl-size">{tbl.total_size}</span>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.table-size-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 16px;
		box-shadow: var(--shadow-sm);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.table-size-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.table-size-title {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.table-size-more {
		font-size: 0.625rem;
		color: var(--text-muted);
	}

	.table-size-rows {
		display: flex;
		flex-direction: column;
		gap: 7px;
	}

	.table-size-row {
		display: grid;
		grid-template-columns: 110px 1fr 56px;
		align-items: center;
		gap: 8px;
	}

	.table-size-row-sk {
		display: grid;
		grid-template-columns: 90px 1fr 50px;
		align-items: center;
		gap: 8px;
	}

	.tbl-name {
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tbl-bar-wrap {
		height: 6px;
		background: var(--surface-subtle);
		border-radius: 999px;
		overflow: hidden;
	}

	.tbl-bar {
		height: 100%;
		border-radius: 999px;
		transition: width 600ms var(--ease-out);
		opacity: 0.85;
	}

	.tbl-size {
		font-size: 0.6875rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
		text-align: right;
		white-space: nowrap;
	}

	.table-size-empty {
		font-size: 0.75rem;
		color: var(--text-muted);
		padding: 16px 0;
		text-align: center;
		opacity: 0.6;
	}
</style>
