<!-- src/routes/(app)/connections/[conn_id]/tables/[table]/+page.svelte -->
<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { page } from '$app/stores';
	import {
		queryRows,
		insertRow,
		bulkDeleteRows,
		detectPrimaryKey,
		listRowLocks,
		type RowFilter,
		type RowSort,
		type ActiveLock,
	} from '$lib/api/tables';
	import type { ForeignKey, TableInfo } from '$lib/api/schema';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { schemaCache } from '$lib/stores/schemaCache.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	import TableGrid        from '$lib/components/table-editor/TableGrid.svelte';
	import SchemaGrid       from '$lib/components/table-editor/SchemaGrid.svelte';
	import SchemaAsSqlView  from '$lib/components/table-editor/SchemaAsSqlView.svelte';
	import TableToolbar     from '$lib/components/table-editor/TableToolbar.svelte';
	import type { ViewMode } from '$lib/components/table-editor/TableToolbar.svelte';
	import FilterBar        from '$lib/components/table-editor/FilterBar.svelte';
	import SortBar          from '$lib/components/table-editor/SortBar.svelte';
	import BulkActionBar    from '$lib/components/table-editor/BulkActionBar.svelte';
	import PaginationBar    from '$lib/components/table-editor/PaginationBar.svelte';
	import ImportSheet      from '$lib/components/table-editor/ImportSheet.svelte';
	import AiAssistantPanel from '$lib/components/ai/AiAssistantPanel.svelte';
	import EmptyState       from '$lib/components/ui/EmptyState.svelte';
	import ConfirmDialog    from '$lib/components/ui/ConfirmDialog.svelte';

	// ── Route params ─────────────────────────────────────────────────
	// SvelteKit guarantees these exist at this route — non-null assertions are safe
	const connId    = $derived($page.params.conn_id!);
	const tableName = $derived($page.params.table!);
	let schema      = $state('public');

	// ── View mode ───────────────────────────────────────────────────
	let viewMode    = $state<ViewMode>('data');
	const isDataMode = $derived(viewMode === 'data');

	// ── Available schemas ───────────────────────────────────────────
	const schemas = $derived(workspace.schema.snapshot?.schemas ?? ['public']);

	// ── Data ─────────────────────────────────────────────────────────
	let rows      = $state<Record<string, unknown>[]>([]);
	let columns   = $state<string[]>([]);
	let totalRows = $state(0);
	let pkColumn  = $state('id');
	let loading   = $state(true);
	let loadError = $state('');

	// ── Table schema ─────────────────────────────────────────────────
	let tableInfo   = $state<TableInfo | null>(null);
	const foreignKeys = $derived(tableInfo?.foreign_keys ?? []);

	/**
	 * Other tables that reference THIS table with ON DELETE CASCADE.
	 * Shown as a warning when deleting rows here.
	 */
	const inboundCascades = $derived(() => {
		const snapshot = workspace.schema.snapshot;
		if (!snapshot) return [];
		const result: { table: string; fk: ForeignKey }[] = [];
		for (const t of snapshot.tables) {
			for (const fk of t.foreign_keys) {
				if (fk.ref_table === tableName && fk.on_delete.toUpperCase() === 'CASCADE') {
					result.push({ table: t.name, fk });
				}
			}
		}
		return result;
	});

	// ── Pagination ───────────────────────────────────────────────────
	let limit  = $state(50);
	let offset = $state(0);

	// ── Filters & sorts ──────────────────────────────────────────────
	let filters     = $state<RowFilter[]>([]);
	let sorts       = $state<RowSort[]>([]);
	let showFilters = $state(false);
	let showSort    = $state(false);

	// ── Selection ────────────────────────────────────────────────────
	let selectedRowKeys = $state<Set<unknown>>(new Set());

	// ── Locks ────────────────────────────────────────────────────────
	let activeLocks   = $state<ActiveLock[]>([]);
	let lockPollTimer: ReturnType<typeof setInterval> | null = null;

	// ── UI ───────────────────────────────────────────────────────────
	let showImport        = $state(false);
	let showAi            = $state(false);
	let bulkDeleting      = $state(false);
	let showBulkConfirm   = $state(false);
	let bulkCascade       = $state(false);
	let isFullscreen      = $state(false);

	function toggleFullscreen() { isFullscreen = !isFullscreen; }

	function openBulkDeleteConfirm() {
		bulkCascade     = false; // reset each time
		showBulkConfirm = true;
	}

	// ── Schema context for AI ─────────────────────────────────────────
	const schemaContext = $derived(() => {
		const t = workspace.tables.find(t => t.name === tableName);
		if (!t) return undefined;
		return `Table: ${tableName}\nColumns: ${t.columns.map(c => `${c.name} ${c.data_type}`).join(', ')}`;
	});

	// ── Load ─────────────────────────────────────────────────────────
	async function loadRows(resetOffset = false) {
		if (resetOffset) offset = 0;
		loading   = true;
		loadError = '';
		try {
			const res = await queryRows(connId, tableName, { filters, sort: sorts, limit, offset }, schema);
			rows      = res.rows;
			columns   = res.columns;
			totalRows = res.total;
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : 'Failed to load rows';
			loadError = msg;
			toasts.error('Could not load table data');
		} finally {
			loading = false;
		}
	}

	async function detectPk() {
		try {
			const res = await detectPrimaryKey(connId, tableName, schema);
			pkColumn  = res.pk_column;
		} catch { pkColumn = 'id'; }
	}

	async function loadTableInfo() {
		// SWR via centralized cache: instant from light cache, heavy in background
		const info = await schemaCache.getTableInfo(connId, tableName, schema);
		if (info) tableInfo = info;
	}

	/** Invalidate cache + refresh after DDL mutations */
	async function handleSchemaChanged() {
		// Invalidate the per-table cache and refresh the global workspace snapshot
		await schemaCache.invalidateAndRefresh(connId, tableName, schema);
		// Re-read fresh data into local state
		const info = await schemaCache.getTableInfo(connId, tableName, schema, true);
		if (info) tableInfo = info;
		await loadRows();
	}

	async function pollLocks() {
		try {
			const res = await listRowLocks(connId, tableName, schema);
			activeLocks = res.locks;
		} catch { /* silent */ }
	}

	// ── Handlers ─────────────────────────────────────────────────────
	let hasGhostRow = $state(false);

	async function handleAddRow() {
		if (viewMode !== 'data') return;
		if (hasGhostRow) {
			toasts.info('Please finish editing or discard the current new row first.');
			return;
		}
		const ghost: Record<string, unknown> = { __isGhost: true };
		for (const col of columns) ghost[col] = null;
		rows = [ghost, ...rows];
		hasGhostRow = true;
	}

	async function handleGhostSubmit(data: Record<string, unknown>) {
		try {
			const submitData = { ...data };
			delete submitData.__isGhost;
			await insertRow(connId, tableName, { data: submitData }, schema);
			toasts.success('Row added');
			hasGhostRow = false;
			await loadRows();
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : 'Unknown error';
			toasts.error('Could not add row', { description: msg });
		}
	}

	function handleGhostCancel() {
		hasGhostRow = false;
		rows = rows.filter(r => !r.__isGhost);
	}

	async function handleBulkDelete() {
		if (selectedRowKeys.size === 0) return;
		bulkDeleting    = true;
		showBulkConfirm = false;
		try {
			const pkValues = Array.from(selectedRowKeys);
			// Phase 1 — preview
			await bulkDeleteRows(connId, tableName, {
				pk_column: pkColumn,
				pk_values: pkValues,
				confirmed: false,
				cascade: bulkCascade,
			}, schema);
			// Phase 2 — execute
			const res = await bulkDeleteRows(connId, tableName, {
				pk_column: pkColumn,
				pk_values: pkValues,
				confirmed: true,
				cascade: bulkCascade,
			}, schema);
			if ('deleted' in res) toasts.success(`Deleted ${res.deleted.toLocaleString()} rows`);
			selectedRowKeys = new Set();
			await loadRows();
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : 'Unknown error';
			toasts.error('Bulk delete failed', { description: msg });
		} finally {
			bulkDeleting = false;
		}
	}

	function handleFiltersChange(f: RowFilter[]) { filters = f; loadRows(true); }
	function handleSortsChange(s: RowSort[])     { sorts   = s; loadRows(true); }
	function handlePage(newOffset: number)        { offset  = newOffset; loadRows(); }
	function handleLimitChange(newLimit: number)  { limit   = newLimit; loadRows(true); }
	function handleSelectAll()                    { selectedRowKeys = new Set(rows.map(r => r[pkColumn])); }

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'r' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); loadRows(); }
		if (e.key === 'Escape' && isFullscreen) isFullscreen = false;
	}

	// Track the current table to avoid reloading on same table
	let mountedTracker = $state('');

	$effect(() => {
		const currentKey = `${connId}::${schema}::${tableName}`;
		if (mountedTracker !== currentKey) {
			mountedTracker = currentKey;
			
			// reset state for new table
			offset = 0;
			selectedRowKeys = new Set();
			hasGhostRow = false;
			filters = [];
			sorts = [];
			
			// Try cache first
			schemaCache.getTableInfo(connId, tableName, schema).then(info => {
				if (info) tableInfo = info;
			});

			detectPk();
			loadRows(true);
		}
	});

	onMount(() => {
		lockPollTimer = setInterval(pollLocks, 10_000);
	});

	onDestroy(() => {
		if (lockPollTimer) clearInterval(lockPollTimer);
	});

	const conn = $derived(workspace.connection);
</script>

<svelte:head>
	<title>{tableName} — {conn?.name ?? 'Tables'} — Calyphant</title>
</svelte:head>

<svelte:window onkeydown={handleKeydown} />

<div class="table-page" class:fullscreen={isFullscreen} class:ai-open={showAi}>
	<div class="table-main">

		<!-- Toolbar row -->
		<div class="toolbar-row">
			<TableToolbar
				tableName={tableName}
				connectionId={connId}
				schemaName={schema}
				{schemas}
				{viewMode}
				totalRows={totalRows}
				loading={loading}
				showFilters={showFilters}
				showSort={showSort}
				filterCount={filters.length}
				sortCount={sorts.length}
				onaddrow={handleAddRow}
				onrefresh={() => viewMode === 'data' ? loadRows() : loadTableInfo()}
				onimport={() => (showImport = true)}
				ontogglefilters={() => (showFilters = !showFilters)}
				ontogglesort={() => (showSort = !showSort)}
				onviewmodechange={(m) => (viewMode = m)}
				onschemachange={(s) => { schema = s; loadRows(true); loadTableInfo(); }}
			/>
			<div class="toolbar-extras">
				<button class="extra-btn" class:active={showAi}
					onclick={() => (showAi = !showAi)} aria-pressed={showAi} title="AI Assistant">
					<span aria-hidden="true">✦</span>
					AI
				</button>
				<button class="extra-btn extra-btn-fs" class:active={isFullscreen}
					onclick={toggleFullscreen} aria-pressed={isFullscreen}
					title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
					aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}>
					{#if isFullscreen}
						<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<polyline points="4 14 10 14 10 20"/>
							<polyline points="20 10 14 10 14 4"/>
							<line x1="10" y1="14" x2="3"  y2="21"/>
							<line x1="21" y1="3"  x2="14" y2="10"/>
						</svg>
					{:else}
						<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<polyline points="15 3 21 3 21 9"/>
							<polyline points="9 21 3 21 3 15"/>
							<line x1="21" y1="3"  x2="14" y2="10"/>
							<line x1="3"  y1="21" x2="10" y2="14"/>
						</svg>
					{/if}
				</button>
			</div>
		</div>

		{#if showFilters}
			<FilterBar columns={columns} filters={filters} onchange={handleFiltersChange} />
		{/if}
		{#if showSort}
			<SortBar columns={columns} sorts={sorts} onchange={handleSortsChange} />
		{/if}

		{#if selectedRowKeys.size > 0}
			<BulkActionBar
				selectedCount={selectedRowKeys.size}
				totalCount={totalRows}
				ondelete={openBulkDeleteConfirm}
				onclearselection={() => (selectedRowKeys = new Set())}
				onselectall={handleSelectAll}
				deleting={bulkDeleting}
			/>
		{/if}

		<div class="grid-area">
			{#if viewMode === 'schema'}
				<SchemaGrid
					connectionId={connId}
					tableName={tableName}
					schemaName={schema}
					tableInfo={tableInfo}
					onschemachanged={handleSchemaChanged}
				/>
			{:else if viewMode === 'sql'}
				<SchemaAsSqlView
					connectionId={connId}
					tableName={tableName}
					schemaName={schema}
					tableInfo={tableInfo}
				/>
			{:else if loadError && rows.length === 0}
				<EmptyState title="Failed to load table" description={loadError}>
					{#snippet icon()}
						<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="1.5"
							stroke-linecap="round" stroke-linejoin="round">
							<circle cx="12" cy="12" r="10"/>
							<line x1="12" y1="8"  x2="12" y2="12"/>
							<line x1="12" y1="16" x2="12.01" y2="16"/>
						</svg>
					{/snippet}
					{#snippet action()}
						<button class="btn btn-secondary" onclick={() => loadRows()}>Retry</button>
					{/snippet}
				</EmptyState>
			{:else}
				<TableGrid
					rows={rows}
					columns={columns}
					pkColumn={pkColumn}
					connectionId={connId}
					tableName={tableName}
					schemaName={schema}
					totalRows={totalRows}
					loading={loading}
					activeLocks={activeLocks}
					foreignKeys={foreignKeys}
					inboundCascades={inboundCascades()}
					selectedRowKeys={selectedRowKeys}
					onselectionchange={(keys) => (selectedRowKeys = keys)}
					onrowupdated={loadRows}
					onrowdeleted={loadRows}
					onghostsubmit={handleGhostSubmit}
					onghostcancel={handleGhostCancel}
				/>
			{/if}
		</div>

		{#if isDataMode}
			<PaginationBar
				total={totalRows}
				offset={offset}
				limit={limit}
				loading={loading}
				onpage={handlePage}
				onlimitchange={handleLimitChange}
			/>
		{/if}
	</div>

	{#if showAi}
		<div class="ai-panel">
			<AiAssistantPanel
				connectionId={connId}
				schemaContext={schemaContext()}
				onSqlGenerated={(sql) => {
					toasts.info('SQL ready', {
						description: 'Open the query editor to run it.',
						action: {
							label: 'Open Query Editor',
							onClick: () => window.open(`/connections/${connId}/query?sql=${encodeURIComponent(sql)}`, '_self'),
						},
					});
				}}
				onclose={() => (showAi = false)}
			/>
		</div>
	{/if}
</div>

<!-- Import -->
<ImportSheet
	open={showImport}
	connectionId={connId}
	tableName={tableName}
	schemaName={schema}
	onclose={() => (showImport = false)}
	onimported={loadRows}
/>

<!-- Bulk delete confirm with cascade toggle -->
<ConfirmDialog
	open={showBulkConfirm}
	title="Delete {selectedRowKeys.size.toLocaleString()} rows?"
	confirmLabel="Delete {selectedRowKeys.size.toLocaleString()} rows"
	loading={bulkDeleting}
	onconfirm={handleBulkDelete}
	oncancel={() => (showBulkConfirm = false)}
>
	<div class="delete-body">
		<p class="delete-desc">
			This will permanently remove
			<strong>{selectedRowKeys.size.toLocaleString()} {selectedRowKeys.size === 1 ? 'row' : 'rows'}</strong>
			from <code>{tableName}</code>.
		</p>

		{#if inboundCascades().length > 0}
			<div class="cascade-box" class:cascade-active={bulkCascade}>
				<div class="cascade-header">
					<div class="cascade-header-left">
						<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
							<line x1="12" y1="9" x2="12" y2="13"/>
							<line x1="12" y1="17" x2="12.01" y2="17"/>
						</svg>
						<span>Cascade delete</span>
					</div>
					<button
						class="cascade-toggle"
						class:on={bulkCascade}
						role="switch"
						aria-checked={bulkCascade}
						onclick={() => (bulkCascade = !bulkCascade)}
						aria-label="Toggle cascade delete"
					>
						<span class="cascade-toggle-thumb"></span>
					</button>
				</div>

				<ul class="cascade-list">
					{#each inboundCascades() as c (c.table)}
						<li>
							<code class="cascade-table">{c.table}</code>
							<span class="cascade-via">via <code>{c.fk.columns.join(', ')}</code></span>
						</li>
					{/each}
				</ul>

				{#if bulkCascade}
					<p class="cascade-on-note">
						Cascade is <strong>on</strong> — related rows in the tables above will also be deleted.
					</p>
				{:else}
					<p class="cascade-off-note">
						Cascade is <strong>off</strong> — if the DB enforces referential integrity this delete may fail.
					</p>
				{/if}
			</div>
		{/if}
	</div>
</ConfirmDialog>

<style>
	.table-page {
		display: flex;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	.table-page.fullscreen {
		position: fixed;
		inset: 0;
		z-index: var(--z-overlay);
		height: 100dvh;
	}

	.table-main {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
		height: 100%;
		overflow: hidden;
	}

	.toolbar-row {
		display: flex;
		align-items: stretch;
		flex-shrink: 0;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
	}

	.toolbar-row :global(.table-toolbar) { flex: 1; border-bottom: none; }

	.toolbar-extras {
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 0 8px;
		border-left: 1px solid var(--border);
		flex-shrink: 0;
	}

	.extra-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 4px 8px;
		height: 28px;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 100ms, color 100ms, border-color 100ms;
		white-space: nowrap;
	}
	.extra-btn:hover { background: var(--surface-subtle); color: var(--text-secondary); border-color: var(--border); }
	.extra-btn.active { background: var(--brand-subtle); color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); }
	.extra-btn-fs { padding: 4px 6px; }
	.extra-btn-fs.active { background: var(--surface-subtle); color: var(--text-primary); border-color: var(--border); }

	.grid-area {
		flex: 1;
		min-height: 0;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	.ai-panel {
		width: 300px;
		flex-shrink: 0;
		height: 100%;
		overflow: hidden;
		border-left: 1px solid var(--border);
		animation: slide-in-right 200ms var(--ease-out);
	}

	@media (max-width: 900px) {
		.ai-panel { position: fixed; top: 0; right: 0; bottom: 0; z-index: var(--z-overlay); box-shadow: var(--shadow-xl); }
	}

	@media (max-width: 640px) {
		.toolbar-extras { padding: 0 4px; gap: 0; }
		.extra-btn span:not([aria-hidden]) { display: none; }
	}

	/* ── Delete dialog ── */
	.delete-body { display: flex; flex-direction: column; gap: 12px; }

	.delete-desc {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		margin: 0;
		line-height: 1.5;
	}
	.delete-desc strong { color: var(--text-primary); font-weight: 600; }
	.delete-desc code   { font-size: 0.75rem; }

	/* Cascade box */
	.cascade-box {
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		overflow: hidden;
		transition: border-color 150ms;
	}
	.cascade-box.cascade-active {
		border-color: color-mix(in srgb, var(--error) 40%, transparent);
	}

	.cascade-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
		background: var(--surface-subtle);
		border-bottom: 1px solid var(--border);
		font-size: 0.75rem;
		font-weight: 500;
	}

	.cascade-header-left { display: flex; align-items: center; gap: 7px; color: var(--warning); }

	.cascade-toggle {
		position: relative;
		width: 32px; height: 18px;
		border-radius: 999px;
		background: var(--border-strong);
		border: none; cursor: pointer; padding: 0;
		transition: background 180ms;
		flex-shrink: 0;
	}
	.cascade-toggle.on { background: var(--error); }

	.cascade-toggle-thumb {
		position: absolute;
		top: 2px; left: 2px;
		width: 14px; height: 14px;
		border-radius: 50%;
		background: white;
		box-shadow: 0 1px 3px rgba(0,0,0,0.2);
		transition: transform 180ms var(--ease-out);
	}
	.cascade-toggle.on .cascade-toggle-thumb { transform: translateX(14px); }

	.cascade-list { list-style: none; padding: 8px 12px; margin: 0; display: flex; flex-direction: column; gap: 5px; }
	.cascade-list li { display: flex; align-items: center; gap: 6px; font-size: 0.75rem; color: var(--text-secondary); }

	.cascade-table { font-family: var(--font-mono); font-size: 0.6875rem; font-weight: 600; color: var(--text-primary); background: none; border: none; padding: 0; }
	.cascade-via { font-size: 0.6875rem; color: var(--text-muted); }
	.cascade-via code { background: none; border: none; padding: 0; font-size: 0.625rem; color: var(--text-muted); }

	.cascade-on-note, .cascade-off-note { font-size: 0.6875rem; margin: 0; padding: 7px 12px; border-top: 1px solid var(--border); line-height: 1.5; }
	.cascade-on-note  { color: var(--error);      background: var(--error-subtle); }
	.cascade-on-note strong  { font-weight: 600; color: var(--error); }
	.cascade-off-note { color: var(--text-muted); background: var(--surface-subtle); }
	.cascade-off-note strong { font-weight: 600; color: var(--text-secondary); }
</style>