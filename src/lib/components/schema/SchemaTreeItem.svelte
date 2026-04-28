<!-- src/lib/components/schema/SchemaTreeItem.svelte -->
<script lang="ts">
	import type { TableInfo } from '$lib/api/schema';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { schemaCache } from '$lib/stores/schemaCache.svelte';

	interface Props {
		table: TableInfo;
		connectionId: string;
		selected?: boolean;
	}

	let { table, connectionId, selected = false }: Props = $props();

	const isExpanded = $derived(workspace.schema.expandedTables.has(table.name));

	function toggle(e: MouseEvent) {
		e.preventDefault();
		e.stopPropagation();
		workspace.toggleTableExpanded(table.name);
	}

	function select() {
		workspace.setSelectedTable(table.name);
	}

	/** Pre-warm the cache on hover so navigation feels instant */
	function handleMouseEnter() {
		schemaCache.preload(connectionId, table.name, table.schema);
	}

	const kindIcon = $derived(() => {
		if (table.kind === 'view') return 'V';
		if (table.kind === 'materialized_view') return 'M';
		return 'T';
	});

	const kindColor = $derived(() => {
		if (table.kind === 'view') return 'var(--dv-relation)';
		if (table.kind === 'materialized_view') return 'var(--dv-index)';
		return 'var(--dv-table)';
	});

	// type icon for column data types
	function typeIcon(dataType: string): string {
		const t = dataType.toLowerCase();
		if (t.includes('int') || t.includes('numeric') || t.includes('decimal') || t.includes('float') || t.includes('double')) return '#';
		if (t.includes('char') || t.includes('text') || t.includes('varchar')) return 'A';
		if (t.includes('bool')) return '✓';
		if (t.includes('timestamp') || t.includes('date') || t.includes('time')) return '◷';
		if (t.includes('json')) return '{}';
		if (t.includes('uuid')) return '⊡';
		if (t.includes('vector')) return '⊹';
		if (t.includes('array')) return '[]';
		return '·';
	}
</script>

<div class="tree-item" class:selected>
	<!-- Row: expand toggle + name + link -->
	<div class="tree-row" class:selected>
		<!-- Expand toggle -->
		{#if table.columns.length > 0}
			<button
				type="button"
				class="expand-btn"
				onclick={toggle}
				aria-expanded={isExpanded}
				aria-label="{isExpanded ? 'Collapse' : 'Expand'} {table.name}"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					width="10"
					height="10"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="3"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					class="chevron"
					class:open={isExpanded}
				>
					<polyline points="9 18 15 12 9 6"/>
				</svg>
			</button>
		{:else}
			<span class="expand-placeholder"></span>
		{/if}

		<!-- Kind badge -->
		<span class="kind-badge" style="color: {kindColor()}; border-color: {kindColor()}20; background: {kindColor()}12;">
			{kindIcon()}
		</span>

		<!-- Table name link -->
		<a
			href="/connections/{connectionId}/tables/{table.name}"
			class="tree-name"
			onclick={select}
			onmouseenter={handleMouseEnter}
			title={table.name}
		>
			{table.name}
		</a>

		<!-- Column count -->
		<span class="col-count">{table.columns.length}</span>
	</div>

	<!-- Expanded columns list -->
	{#if isExpanded}
		<div class="columns-list" aria-label="Columns in {table.name}">
			{#each table.columns as col (col.name)}
				<div
					class="column-row"
					class:pk={col.is_primary_key}
					title="{col.name} — {col.data_type}{col.nullable ? '' : ' NOT NULL'}"
				>
					<span class="col-type-icon" aria-hidden="true">{typeIcon(col.data_type)}</span>
					<span class="col-name" class:pk-name={col.is_primary_key}>{col.name}</span>
					<span class="col-type">{col.data_type}</span>
					{#if col.is_primary_key}
						<span class="pk-key" aria-label="Primary key" title="Primary key">🔑</span>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.tree-item {
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-md);
		overflow: hidden;
	}

	/* ── Row ── */
	.tree-row {
		display: flex;
		align-items: center;
		gap: 5px;
		padding: 4px 6px;
		border-radius: var(--radius-md);
		cursor: default;
		transition: background 100ms ease;
	}

	.tree-row:hover {
		background: var(--surface-subtle);
	}

	.tree-row.selected {
		background: var(--brand-subtle);
	}

	/* ── Expand button ── */
	.expand-btn {
		flex-shrink: 0;
		width: 16px;
		height: 16px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: none;
		border: none;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-xs);
		padding: 0;
		transition: color 100ms ease;
	}

	.expand-btn:hover { color: var(--text-primary); }

	.expand-placeholder {
		flex-shrink: 0;
		width: 16px;
	}

	.chevron {
		transition: transform 150ms var(--ease-out);
	}

	.chevron.open {
		transform: rotate(90deg);
	}

	/* ── Kind badge ── */
	.kind-badge {
		flex-shrink: 0;
		width: 16px;
		height: 16px;
		border-radius: 3px;
		border: 1px solid;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.5625rem;
		font-weight: 700;
		font-family: var(--font-mono);
		letter-spacing: 0;
	}

	/* ── Table name ── */
	.tree-name {
		flex: 1;
		min-width: 0;
		font-size: 0.8125rem;
		color: var(--text-primary);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		transition: color 100ms ease;
	}

	.tree-name:hover {
		color: var(--brand);
		text-decoration: none;
	}

	.selected .tree-name {
		color: var(--brand);
		font-weight: 500;
	}

	/* ── Column count ── */
	.col-count {
		flex-shrink: 0;
		font-size: 0.625rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
		min-width: 20px;
		text-align: right;
	}

	/* ── Columns list ── */
	.columns-list {
		display: flex;
		flex-direction: column;
		padding: 2px 0 4px 24px;
		gap: 1px;
		border-left: 1px solid var(--border);
		margin-left: 14px;
	}

	.column-row {
		display: flex;
		align-items: center;
		gap: 5px;
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		font-size: 0.6875rem;
		color: var(--text-secondary);
		transition: background 80ms ease;
	}

	.column-row:hover {
		background: var(--surface-subtle);
	}

	.column-row.pk {
		color: var(--text-primary);
	}

	.col-type-icon {
		flex-shrink: 0;
		width: 12px;
		font-family: var(--font-mono);
		font-size: 0.5625rem;
		color: var(--text-muted);
		text-align: center;
	}

	.col-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--font-mono);
	}

	.pk-name {
		color: var(--brand);
		font-weight: 500;
	}

	.col-type {
		flex-shrink: 0;
		font-size: 0.5625rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
		max-width: 80px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pk-key {
		flex-shrink: 0;
		font-size: 0.5rem;
	}
</style>
