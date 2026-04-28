<!-- src/lib/components/table-editor/TableToolbar.svelte -->
<script lang="ts">
	import ExportMenu from './ExportMenu.svelte';

	export type ViewMode = 'data' | 'schema' | 'sql';

	interface Props {
		tableName: string;
		connectionId: string;
		schemaName?: string;
		schemas?: string[];
		viewMode?: ViewMode;
		totalRows: number;
		loading?: boolean;
		showFilters: boolean;
		showSort: boolean;
		filterCount: number;
		sortCount: number;
		onaddrow: () => void;
		onrefresh: () => void;
		onimport: () => void;
		ontogglefilters: () => void;
		ontogglesort: () => void;
		onviewmodechange?: (mode: ViewMode) => void;
		onschemachange?: (schema: string) => void;
	}

	let {
		tableName,
		connectionId,
		schemaName = 'public',
		schemas = ['public'],
		viewMode = 'data',
		totalRows,
		loading = false,
		showFilters,
		showSort,
		filterCount,
		sortCount,
		onaddrow,
		onrefresh,
		onimport,
		ontogglefilters,
		ontogglesort,
		onviewmodechange,
		onschemachange,
	}: Props = $props();

	const isDataMode = $derived(viewMode === 'data');
</script>

<div class="table-toolbar" role="toolbar" aria-label="Table actions">
	<!-- Left group -->
	<div class="toolbar-left">
		<!-- Schema selector -->
		{#if schemas.length > 1}
			<select
				class="toolbar-schema-select"
				value={schemaName}
				onchange={(e) => onschemachange?.((e.target as HTMLSelectElement).value)}
				aria-label="Select schema"
			>
				{#each schemas as s (s)}<option value={s}>{s}</option>{/each}
			</select>
			<span class="toolbar-schema-dot" aria-hidden="true">›</span>
		{/if}

		<div class="toolbar-table-info">
			<span class="toolbar-table-name">{tableName}</span>
			{#if !loading && isDataMode}
				<span class="toolbar-row-count">{totalRows.toLocaleString()} rows</span>
			{:else if loading}
				<span class="toolbar-row-count loading">Loading…</span>
			{/if}
		</div>

		<!-- View mode toggle -->
		<div class="toolbar-view-toggle" role="tablist" aria-label="View mode">
			<button class="vt-btn" class:active={viewMode === 'data'}
				onclick={() => onviewmodechange?.('data')} role="tab" aria-selected={viewMode === 'data'}>
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>
				</svg>
				Data
			</button>
			<button class="vt-btn" class:active={viewMode === 'schema'}
				onclick={() => onviewmodechange?.('schema')} role="tab" aria-selected={viewMode === 'schema'}>
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="9"/>
				</svg>
				Schema
			</button>
			<button class="vt-btn" class:active={viewMode === 'sql'}
				onclick={() => onviewmodechange?.('sql')} role="tab" aria-selected={viewMode === 'sql'}>
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>
				</svg>
				SQL
			</button>
		</div>
	</div>

	<!-- Right group -->
	<div class="toolbar-right">
		{#if isDataMode}
			<!-- Filter toggle -->
			<button
				class="toolbar-btn"
				class:active={showFilters}
				class:has-count={filterCount > 0}
				onclick={ontogglefilters}
				aria-pressed={showFilters}
				aria-label="Toggle filters"
				title="Filters"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
				</svg>
				Filters
				{#if filterCount > 0}
					<span class="toolbar-badge">{filterCount}</span>
				{/if}
			</button>

			<!-- Sort toggle -->
			<button
				class="toolbar-btn"
				class:active={showSort}
				class:has-count={sortCount > 0}
				onclick={ontogglesort}
				aria-pressed={showSort}
				aria-label="Toggle sort"
				title="Sort"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="3" y1="6" x2="21" y2="6"/>
					<line x1="6" y1="12" x2="18" y2="12"/>
					<line x1="9" y1="18" x2="15" y2="18"/>
				</svg>
				Sort
				{#if sortCount > 0}
					<span class="toolbar-badge">{sortCount}</span>
				{/if}
			</button>

			<div class="toolbar-divider"></div>
		{/if}

		<!-- Refresh -->
		<button
			class="toolbar-btn"
			onclick={onrefresh}
			disabled={loading}
			aria-label="Refresh data"
			title="Refresh"
		>
			<svg
				class:animate-spin={loading}
				xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="23 4 23 10 17 10"/>
				<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
			</svg>
			Refresh
		</button>

		{#if isDataMode}
			<!-- Import -->
			<button class="toolbar-btn" onclick={onimport} title="Import CSV/JSON/Excel">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
					<polyline points="17 8 12 3 7 8"/>
					<line x1="12" y1="3" x2="12" y2="15"/>
				</svg>
				Import
			</button>

			<!-- Export -->
			<ExportMenu
				{connectionId}
				tableName={tableName}
				schemaName={schemaName}
				totalRows={totalRows}
			/>

			<div class="toolbar-divider"></div>

			<!-- Add row -->
			<button class="toolbar-btn toolbar-btn-primary" onclick={onaddrow} title="Insert new row">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
				</svg>
				Add row
			</button>
		{/if}
	</div>
</div>

<style>
	.table-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		flex-shrink: 0;
	}

	.toolbar-left {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	/* ── Schema selector ── */
	.toolbar-schema-select {
		height: 26px; padding: 0 6px;
		font-size: 0.75rem; font-family: var(--font-mono); font-weight: 500;
		background: var(--surface-subtle); border: 1px solid var(--border);
		border-radius: var(--radius-sm); color: var(--text-secondary);
		cursor: pointer; outline: none; transition: border-color 100ms;
	}
	.toolbar-schema-select:focus { border-color: var(--brand); }

	.toolbar-schema-dot {
		color: var(--text-muted); font-size: 0.875rem; font-weight: 300; flex-shrink: 0;
	}

	.toolbar-table-info {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}

	.toolbar-table-name {
		font-size: 0.875rem;
		font-weight: 600;
		font-family: var(--font-mono);
		color: var(--text-primary);
	}

	.toolbar-row-count {
		font-size: 0.6875rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.toolbar-row-count.loading { opacity: 0.5; }

	/* ── View mode toggle ── */
	.toolbar-view-toggle {
		display: inline-flex;
		align-items: center;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 2px;
		gap: 1px;
		margin-left: 4px;
	}

	.vt-btn {
		display: inline-flex; align-items: center; gap: 4px;
		padding: 3px 8px; height: 24px;
		background: none; border: none; border-radius: calc(var(--radius-md) - 2px);
		cursor: pointer; font-size: 0.6875rem; font-weight: 500;
		color: var(--text-muted); transition: all 100ms;
		white-space: nowrap;
	}
	.vt-btn:hover { color: var(--text-secondary); background: var(--surface); }
	.vt-btn.active {
		background: var(--surface);
		color: var(--text-primary);
		box-shadow: 0 1px 2px rgba(0,0,0,0.06);
		font-weight: 600;
	}

	.toolbar-right {
		display: flex;
		align-items: center;
		gap: 4px;
	}

	.toolbar-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 5px 10px;
		height: 30px;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-secondary);
		transition: background 100ms ease, color 100ms ease, border-color 100ms ease;
		white-space: nowrap;
	}

	.toolbar-btn:hover:not(:disabled) {
		background: var(--surface-subtle);
		color: var(--text-primary);
		border-color: var(--border);
	}

	.toolbar-btn:disabled { opacity: 0.4; cursor: not-allowed; }

	.toolbar-btn.active {
		background: var(--brand-subtle);
		color: var(--brand);
		border-color: color-mix(in srgb, var(--brand) 30%, transparent);
	}

	.toolbar-btn.active:hover {
		background: var(--brand-subtle);
		color: var(--brand);
	}

	.toolbar-badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 16px;
		height: 16px;
		padding: 0 4px;
		background: var(--brand);
		color: white;
		font-size: 0.5625rem;
		font-weight: 700;
		border-radius: 999px;
		line-height: 1;
	}

	.toolbar-btn-primary {
		background: var(--brand);
		color: white;
		border-color: var(--brand);
	}

	.toolbar-btn-primary:hover:not(:disabled) {
		background: var(--brand-hover);
		border-color: var(--brand-hover);
		color: white;
	}

	.toolbar-divider {
		width: 1px;
		height: 18px;
		background: var(--border);
		margin: 0 4px;
		flex-shrink: 0;
	}

	@media (max-width: 768px) {
		.toolbar-view-toggle { display: none; }
		.toolbar-schema-select { max-width: 80px; }
	}
</style>
