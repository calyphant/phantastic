<!-- src/lib/components/schema/TableCard.svelte -->
<script lang="ts">
	import type { TableMeta } from '$lib/api/tables';
	import { formatBytes } from '$lib/utils/format';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		table: TableMeta;
		connectionId: string;
		selected?: boolean;
	}

	let { table, connectionId, selected = false }: Props = $props();

	const kindLabel = $derived(
		table.table_type === 'VIEW' ? 'view' :
		table.table_type === 'MATERIALIZED VIEW' ? 'mat view' : 'table'
	);

	const kindVariant = $derived(
		table.table_type === 'VIEW' ? 'info' :
		table.table_type === 'MATERIALIZED VIEW' ? 'pulse' : 'neutral'
	);
</script>

<a
	href="/connections/{connectionId}/tables/{table.table_name}"
	class="table-card"
	class:selected
	aria-label="Open {table.table_name}"
>
	<!-- Kind badge + name -->
	<div class="tc-header">
		<div class="tc-name-row">
			<span class="tc-kind-dot" class:view={table.table_type !== 'BASE TABLE'}></span>
			<span class="tc-name">{table.table_name}</span>
		</div>
		<Badge variant={kindVariant}>{kindLabel}</Badge>
	</div>

	<!-- Stats row -->
	<div class="tc-stats">
		<div class="tc-stat">
			<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="8" y1="6" x2="21" y2="6"/>
				<line x1="8" y1="12" x2="21" y2="12"/>
				<line x1="8" y1="18" x2="21" y2="18"/>
				<line x1="3" y1="6" x2="3.01" y2="6"/>
				<line x1="3" y1="12" x2="3.01" y2="12"/>
				<line x1="3" y1="18" x2="3.01" y2="18"/>
			</svg>
			<span>{table.row_estimate.toLocaleString()} rows</span>
		</div>
		<div class="tc-stat">
			<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
				<line x1="3" y1="9" x2="21" y2="9"/>
				<line x1="9" y1="21" x2="9" y2="9"/>
			</svg>
			<span>{table.column_count} cols</span>
		</div>
		<div class="tc-stat tc-size">
			<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<ellipse cx="12" cy="5" rx="9" ry="3"/>
				<path d="M3 5v14a9 3 0 0 0 18 0V5"/>
				<path d="M3 12a9 3 0 0 0 18 0"/>
			</svg>
			<span>{formatBytes(Number(table.size))}</span>
		</div>
	</div>

	<!-- Hover arrow -->
	<span class="tc-arrow" aria-hidden="true">→</span>
</a>

<style>
	.table-card {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 16px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		text-decoration: none;
		position: relative;
		transition:
			border-color 120ms ease,
			box-shadow 120ms ease,
			transform 120ms ease;
		box-shadow: var(--shadow-sm);
		overflow: hidden;
	}

	.table-card:hover {
		border-color: var(--brand);
		box-shadow: var(--shadow-md);
		transform: translateY(-1px);
		text-decoration: none;
	}

	.table-card.selected {
		border-color: var(--brand);
		background: var(--brand-subtle);
	}

	.tc-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.tc-name-row {
		display: flex;
		align-items: center;
		gap: 7px;
		min-width: 0;
	}

	.tc-kind-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		flex-shrink: 0;
		background: var(--dv-table);
	}

	.tc-kind-dot.view {
		background: var(--dv-relation);
	}

	.tc-name {
		font-size: 0.875rem;
		font-weight: 600;
		font-family: var(--font-mono);
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tc-stats {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}

	.tc-stat {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.tc-size {
		margin-left: auto;
	}

	.tc-arrow {
		position: absolute;
		right: 14px;
		top: 50%;
		transform: translateY(-50%) translateX(4px);
		font-size: 1rem;
		color: var(--brand);
		opacity: 0;
		transition: opacity 120ms ease, transform 120ms ease;
	}

	.table-card:hover .tc-arrow {
		opacity: 1;
		transform: translateY(-50%) translateX(0);
	}
</style>
