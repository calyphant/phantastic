<!-- src/routes/(app)/connections/[conn_id]/schema/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import {
		getSchemaSnapshot,
		getColumnTypes,
		dropTable,
		dropColumn,
		dropIndex,
		dropConstraint,
		dropEnum,
		renameTable,
		type ColumnType,
		type TableInfo,
		type SqlPreviewResponse,
	} from '$lib/api/schema';
	import { captureSnapshot, autoMigrate } from '$lib/api/schema-intelligence';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { realtime } from '$lib/stores/realtime.svelte';

	import ColumnRow        from '$lib/components/schema/ColumnRow.svelte';
	import CreateTableForm  from '$lib/components/schema/CreateTableForm.svelte';
	import AddColumnForm    from '$lib/components/schema/AddColumnForm.svelte';
	import AlterColumnForm  from '$lib/components/schema/AlterColumnForm.svelte';
	import IndexForm        from '$lib/components/schema/IndexForm.svelte';
	import ForeignKeyForm   from '$lib/components/schema/ForeignKeyForm.svelte';
	import ConstraintForm   from '$lib/components/schema/ConstraintForm.svelte';
	import EnumForm         from '$lib/components/schema/EnumForm.svelte';
	import CommentEditor    from '$lib/components/schema/CommentEditor.svelte';
	import SqlPreviewPanel  from '$lib/components/schema/SqlPreviewPanel.svelte';
	import DropConfirmPanel from '$lib/components/schema/DropConfirmPanel.svelte';
	import Badge            from '$lib/components/ui/Badge.svelte';
	import Button           from '$lib/components/ui/Button.svelte';
	import Skeleton         from '$lib/components/ui/Skeleton.svelte';
	import EmptyState       from '$lib/components/ui/EmptyState.svelte';
	import CodeBlock        from '$lib/components/ui/CodeBlock.svelte';

	const connId = $derived($page.params.conn_id ?? '');

	// ── Mode ─────────────────────────────────────────────────────────
	type EditorMode = 'visual' | 'ddl';
	let mode = $state<EditorMode>('visual');

	// DDL editor state
	let ddlSql        = $state('');
	let ddlPreview    = $state<SqlPreviewResponse | null>(null);

	function getErrorMessage(error: unknown): string {
		if (error instanceof Error) return error.message;
		if (typeof error === 'string') return error;
		if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
			return (error as { message: string }).message;
		}
		return 'Unknown error';
	}

	// ── Selected table ────────────────────────────────────────────────
	let selectedTableName = $state<string | null>(null);
	let tableSearch       = $state('');

	let columnTypes = $state<ColumnType[]>([]);
	let columnTypesLoading = $state(false);
	let columnTypesError: string | null = $state(null);

	const tables = $derived(workspace.tables);
	const enums  = $derived(workspace.enums);

	const filteredTables = $derived(
		tableSearch.trim()
			? tables.filter(t => t.name.toLowerCase().includes(tableSearch.toLowerCase()))
			: tables
	);

	const selectedTable = $derived<TableInfo | null>(
		tables.find(t => t.name === selectedTableName) ?? null
	);

	// ── Active right panel ────────────────────────────────────────────
	type RightPanel =
		| { type: 'none' }
		| { type: 'create-table' }
		| { type: 'add-column' }
		| { type: 'alter-column'; column: TableInfo['columns'][number] }
		| { type: 'add-index' }
		| { type: 'add-fk' }
		| { type: 'add-constraint' }
		| { type: 'create-enum' }
		| { type: 'comment-table' }
		| { type: 'comment-column'; column: TableInfo['columns'][number] }
		| { type: 'drop-table'; token?: string | null }
		| { type: 'drop-column'; column: TableInfo['columns'][number]; token?: string | null }
		| { type: 'drop-index'; indexName: string; token?: string | null }
		| { type: 'drop-constraint'; constraintName: string; token?: string | null }
		| { type: 'drop-enum'; enumName: string; token?: string | null }
		| { type: 'rename-table' };

	let panel = $state<RightPanel>({ type: 'none' });

	// Active tab within a table view
	type TableTab = 'columns' | 'indexes' | 'constraints' | 'fks';
	let activeTab = $state<TableTab>('columns');

	// ── Drop in progress ─────────────────────────────────────────────
	let dropping = $state(false);

	// ── Rename state ─────────────────────────────────────────────────
	let renameValue    = $state('');
	let renamePreview  = $state<SqlPreviewResponse | null>(null);
	let renaming       = $state(false);
	let applyingRename = $state(false);

	// ── Auto-migrate snapshot ────────────────────────────────────────
	let snapshotId     = $state<string | null>(null);
	let autoMigrating  = $state(false);

	// ── Load / refresh ────────────────────────────────────────────────
	async function refreshSchema() {
		workspace.setSchemaLoading(true);
		try {
			const snapshot = await getSchemaSnapshot(connId);
			workspace.setSchemaSnapshot(snapshot);
			// Re-select if the table still exists
			if (selectedTableName && !snapshot.tables.find(t => t.name === selectedTableName)) {
				selectedTableName = snapshot.tables[0]?.name ?? null;
			}
		} catch {
			workspace.setSchemaError('Failed to refresh schema');
		}
	}

	async function loadColumnTypes() {
		columnTypesLoading = true;
		columnTypesError = null;
		try {
			const res = await getColumnTypes();
			columnTypes = res.column_types;
		} catch (error: unknown) {
			columnTypesError = getErrorMessage(error) || 'Failed to load column types';
			columnTypes = [];
		} finally {
			columnTypesLoading = false;
		}
	}

	async function startCaptureSnapshot() {
		try {
			const res = await captureSnapshot(connId);
			snapshotId = res.snapshot_id;
			if (res && 'redis_available' in res && !res.redis_available) {
				toasts.warning('Snapshot stored locally only (Redis unavailable)');
			}
		} catch {
			// Non-fatal — visual editing still works, just no auto-migrate
		}
	}

	async function handleAutoMigrate() {
		if (!snapshotId) return;
		autoMigrating = true;
		try {
			const res = await autoMigrate(connId, {
				snapshot_id: snapshotId,
				label: `schema_changes_${new Date().toISOString().slice(0, 10)}`,
			});
			if (res.created) {
				toasts.success('Migration created', {
					description: res.label,
					action: {
						label: 'View migration',
						onClick: () => window.location.href = `/connections/${connId}/migrations`,
					},
				});
				snapshotId = null;
			} else {
				toasts.info('No schema changes detected');
			}
		} catch (error: unknown) {
			toasts.error(getErrorMessage(error) || 'Auto-migrate failed');
		} finally {
			autoMigrating = false;
		}
	}

	// ── Drop handlers ─────────────────────────────────────────────────
	async function handleDropTable(cascade: boolean) {
		if (!selectedTableName) return;
		dropping = true;
		try {
			// Phase 1: dry run to get confirm token
			const p1 = await dropTable(connId, selectedTableName, { dry_run: false, cascade, confirmed: false });
			if (p1.requires_confirmation && p1.confirm_token) {
				// Phase 2: confirm
				await dropTable(connId, selectedTableName, { dry_run: false, cascade, confirmed: true, confirm_token: p1.confirm_token });
			}
			toasts.success(`Table "${selectedTableName}" dropped`);
			selectedTableName = null;
			panel = { type: 'none' };
			await refreshSchema();
		} catch (error: unknown) {
			toasts.error(getErrorMessage(error) || 'Drop failed');
		} finally {
			dropping = false;
		}
	}

	async function handleDropColumn(col: TableInfo['columns'][number], cascade: boolean) {
		if (!selectedTableName) return;
		dropping = true;
		try {
			const p1 = await dropColumn(connId, { table_name: selectedTableName, column_name: col.name, cascade, dry_run: false, confirmed: false });
			if (p1.requires_confirmation && p1.confirm_token) {
				await dropColumn(connId, { table_name: selectedTableName, column_name: col.name, cascade, dry_run: false, confirmed: true, confirm_token: p1.confirm_token });
			}
			toasts.success(`Column "${col.name}" dropped`);
			panel = { type: 'none' };
			await refreshSchema();
		} catch (error: unknown) {
			toasts.error(getErrorMessage(error) || 'Drop failed');
		} finally {
			dropping = false;
		}
	}

	async function handleDropIndex(indexName: string) {
		dropping = true;
		try {
			const p1 = await dropIndex(connId, indexName, { dry_run: false, confirmed: false });
			if (p1.requires_confirmation && p1.confirm_token) {
				await dropIndex(connId, indexName, { dry_run: false, confirmed: true, confirm_token: p1.confirm_token });
			}
			toasts.success(`Index "${indexName}" dropped`);
			panel = { type: 'none' };
			await refreshSchema();
		} catch (error: unknown) {
			toasts.error(getErrorMessage(error) || 'Drop failed');
		} finally {
			dropping = false;
		}
	}

	async function handleDropConstraint(constraintName: string, cascade: boolean) {
		if (!selectedTableName) return;
		dropping = true;
		try {
			await dropConstraint(connId, constraintName, { table: selectedTableName, cascade, dry_run: false, confirmed: true });
			toasts.success(`Constraint "${constraintName}" dropped`);
			panel = { type: 'none' };
			await refreshSchema();
		} catch (error: unknown) {
			toasts.error(getErrorMessage(error) || 'Drop failed');
		} finally {
			dropping = false;
		}
	}

	async function handleDropEnum(enumName: string) {
		dropping = true;
		try {
			await dropEnum(connId, enumName, { dry_run: false, confirmed: true });
			toasts.success(`Enum "${enumName}" dropped`);
			panel = { type: 'none' };
			await refreshSchema();
		} catch (error: unknown) {
			toasts.error(getErrorMessage(error) || 'Drop failed');
		} finally {
			dropping = false;
		}
	}

	// ── Rename table ─────────────────────────────────────────────────
	async function previewRename() {
		if (!selectedTableName || !renameValue.trim()) return;
		renaming = true;
		try {
			renamePreview = await renameTable(connId, selectedTableName, { new_name: renameValue.trim(), dry_run: true });
		} catch (error: unknown) { toasts.error(getErrorMessage(error) || 'Preview failed'); }
		finally { renaming = false; }
	}

	async function applyRename() {
		if (!selectedTableName || !renameValue.trim()) return;
		applyingRename = true;
		try {
			await renameTable(connId, selectedTableName, { new_name: renameValue.trim(), dry_run: false });
			toasts.success(`Table renamed to "${renameValue}"`);
			selectedTableName = renameValue.trim();
			renamePreview = null;
			panel = { type: 'none' };
			await refreshSchema();
		} catch (error: unknown) { toasts.error(getErrorMessage(error) || 'Rename failed'); }
		finally { applyingRename = false; }
	}

	// ── Schema refreshed callback ─────────────────────────────────────
	function afterMutation() {
		panel = { type: 'none' };
		refreshSchema();
	}

	onMount(() => {
		// Load schema in background if not already loaded
		if (!workspace.schema.snapshot) {
			refreshSchema();
		} else if (!selectedTableName && tables.length) {
			selectedTableName = tables[0].name;
		}

		// Load supported column types
		loadColumnTypes();

		// Capture snapshot in background
		startCaptureSnapshot();

		// Listen for realtime schema changes
		const unsub = realtime.on('schema_changed', () => refreshSchema());
		return unsub;
	});

	// Auto-select first table when schema loads
	$effect(() => {
		if (tables.length && !selectedTableName) {
			selectedTableName = tables[0].name;
		}
	});

	const conn = $derived(workspace.connection);
</script>

<svelte:head>
	<title>Schema — {conn?.name ?? 'Connection'} — Calyphant</title>
</svelte:head>

<div class="schema-page">

	<!-- ── Left: table list ── -->
	<div class="sp-list">
		<div class="sp-list-header">
			<h1 class="sp-list-title">Schema</h1>

			<!-- Mode toggle -->
			<div class="sp-mode-toggle" role="group" aria-label="Editor mode">
				<button class="sp-mode-btn" class:active={mode === 'visual'} onclick={() => (mode = 'visual')}>
					Visual
				</button>
				<button class="sp-mode-btn" class:active={mode === 'ddl'} onclick={() => (mode = 'ddl')}>
					DDL
				</button>
			</div>
		</div>

		<div class="sp-list-actions">
			<button class="sp-new-table-btn" onclick={() => { panel = { type: 'create-table' }; selectedTableName = null; }}>
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
				</svg>
				New table
			</button>
			<button class="sp-new-enum-btn" onclick={() => (panel = { type: 'create-enum' })}>
				+ Enum
			</button>
			<button class="sp-refresh-btn" onclick={refreshSchema} title="Refresh schema" aria-label="Refresh">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="23 4 23 10 17 10"/>
					<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
				</svg>
			</button>
		</div>

		<!-- Search -->
		<div class="sp-list-search-wrap">
			<svg class="sp-search-icon" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
				viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
			</svg>
			<input type="search" class="input sp-list-search" placeholder="Filter tables…" bind:value={tableSearch} aria-label="Filter tables" />
		</div>

		<!-- Column types lookup -->
		<div class="sp-column-types">
			<h2 class="sp-column-types-title">Column types</h2>
			{#if columnTypesLoading}
				<p class="sp-column-types-note">Loading supported types…</p>
			{:else if columnTypesError}
				<p class="sp-column-types-note sp-error">{columnTypesError}</p>
			{:else}
				<div class="sp-column-types-list">
					{#each columnTypes.slice(0, 8) as type (type.type)}
						<span class="sp-column-type-chip" title={type.note ?? type.requires_extension ?? type.name}>{type.type}</span>
					{/each}
				</div>
				{#if columnTypes.length > 8}
					<p class="sp-column-types-note">Plus {columnTypes.length - 8} more types…</p>
				{/if}
			{/if}
		</div>

		<!-- Table list -->
		<div class="sp-list-body">
			{#if workspace.schema.isLoading}
				{#each Array.from({ length: 5 }, (_, index) => index) as skeletonIndex (skeletonIndex)}
					<div class="sp-tbl-skeleton">
						<Skeleton width="60%" height="13px" />
						<Skeleton width="40%" height="10px" />
					</div>
				{/each}

			{:else}
				{#if filteredTables.length === 0 && !tableSearch}
					<div class="sp-empty-list">
						<p>No tables yet.</p>
						<button class="sp-new-table-btn-inline" onclick={() => (panel = { type: 'create-table' })}>
							Create first table →
						</button>
					</div>
				{:else}
					{#each filteredTables as t (t.name)}
						<button
							class="sp-table-item"
							class:active={selectedTableName === t.name && panel.type !== 'create-table' && panel.type !== 'create-enum'}
							onclick={() => { selectedTableName = t.name; panel = { type: 'none' }; activeTab = 'columns'; }}
						>
							<span class="sp-tbl-kind" class:view={t.kind !== 'table'}>
								{t.kind === 'table' ? 'T' : t.kind === 'view' ? 'V' : 'M'}
							</span>
							<span class="sp-tbl-name">{t.name}</span>
							<span class="sp-tbl-cols">{t.columns.length}</span>
						</button>
					{/each}
				{/if}

				{#if enums.length > 0}
					<div class="sp-section-divider">Enums</div>
					{#each enums as en (en.name)}
						<div class="sp-enum-item">
							<span class="sp-enum-badge">E</span>
							<span class="sp-enum-name">{en.name}</span>
							<button
								class="sp-enum-drop"
								onclick={() => (panel = { type: 'drop-enum', enumName: en.name })}
								title="Drop enum"
								aria-label="Drop {en.name}"
							>✕</button>
						</div>
					{/each}
				{/if}
			{/if}
		</div>

		<!-- Auto-migrate button (when snapshot exists) -->
		{#if snapshotId}
			<div class="sp-automigrate">
				<Button
					variant="primary"
					size="sm"
					loading={autoMigrating}
					onclick={handleAutoMigrate}
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<polyline points="17 1 21 5 17 9"/>
						<path d="M3 11V9a4 4 0 0 1 4-4h14"/>
						<polyline points="7 23 3 19 7 15"/>
						<path d="M21 13v2a4 4 0 0 1-4 4H3"/>
					</svg>
					Generate migration
				</Button>
				<span class="sp-automigrate-hint">from visual changes</span>
			</div>
		{/if}
	</div>

	<!-- ── Center: table detail ── -->
	<div class="sp-detail">
		{#if mode === 'ddl'}
			<!-- DDL Editor mode -->
			<div class="sp-ddl-mode">
				<div class="sp-ddl-header">
					<span class="sp-ddl-title">DDL Editor</span>
					<p class="sp-ddl-hint">Write raw DDL SQL. Use the Visual tab for guided editing.</p>
				</div>
				<textarea
					class="sp-ddl-textarea"
					placeholder="-- Write DDL SQL here&#10;ALTER TABLE users ADD COLUMN bio TEXT;&#10;CREATE INDEX CONCURRENTLY idx_users_email ON users (email);"
					bind:value={ddlSql}
					spellcheck="false"
				></textarea>
				{#if ddlPreview}
					<div class="sp-ddl-preview">
						<SqlPreviewPanel
							preview={ddlPreview}
							title="DDL Preview"
							onApply={() => { ddlPreview = null; toasts.info('DDL applied via preview'); refreshSchema(); }}
							onCancel={() => (ddlPreview = null)}
						/>
					</div>
				{/if}
				<div class="sp-ddl-footer">
					<Button variant="secondary" onclick={() => (ddlSql = '')}>Clear</Button>
					<Button variant="primary" disabled={!ddlSql.trim()} onclick={() => toasts.info('Use the query editor to execute arbitrary SQL', { description: 'DDL preview is coming soon.' })}>
						Execute DDL
					</Button>
				</div>
			</div>

		{:else if selectedTable}
			<!-- Visual mode: table detail -->
			<div class="sp-table-detail">
				<!-- Table header -->
				<div class="sp-td-header">
					<div class="sp-td-title-row">
						<div class="sp-td-title-group">
							<h2 class="sp-td-name">{selectedTable.name}</h2>
							<Badge variant={selectedTable.kind === 'table' ? 'neutral' : 'info'}>
								{selectedTable.kind.replace('_', ' ')}
							</Badge>
							{#if selectedTable.row_count_estimate > 0}
								<span class="sp-td-row-count">~{selectedTable.row_count_estimate.toLocaleString()} rows</span>
							{/if}
						</div>

						<div class="sp-td-actions">
							<button
								class="sp-td-action-btn"
								onclick={() => { renameValue = selectedTable.name; panel = { type: 'rename-table' }; }}
								title="Rename table"
							>
								<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
									fill="none" stroke="currentColor" stroke-width="2"
									stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
									<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
									<path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
								</svg>
								Rename
							</button>
							<button
								class="sp-td-action-btn"
								onclick={() => (panel = { type: 'comment-table' })}
								title="Edit comment"
							>
								<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
									fill="none" stroke="currentColor" stroke-width="2"
									stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
									<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
								</svg>
								Comment
							</button>
							<button
								class="sp-td-action-btn sp-td-drop-btn"
								onclick={() => (panel = { type: 'drop-table' })}
								title="Drop table"
							>
								<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
									fill="none" stroke="currentColor" stroke-width="2"
									stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
									<polyline points="3 6 5 6 21 6"/>
									<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
								</svg>
								Drop
							</button>
						</div>
					</div>

					{#if selectedTable.view_definition}
						<div class="sp-view-def">
							<span class="sp-view-label">View definition</span>
							<CodeBlock code={selectedTable.view_definition} language="sql" maxHeight="120px" showCopy />
						</div>
					{/if}
				</div>

				<!-- Tabs -->
				<div class="sp-td-tabs" role="tablist">
					{#each ([
						['columns',     'Columns',     selectedTable.columns.length],
						['indexes',     'Indexes',     selectedTable.indexes.length],
						['constraints', 'Constraints', selectedTable.unique_constraints.length + selectedTable.check_constraints.length],
						['fks',         'Foreign Keys', selectedTable.foreign_keys.length],
					] as const) as [val, label, count] (val)}
						<button
							class="sp-td-tab"
							class:active={activeTab === val}
							role="tab"
							aria-selected={activeTab === val}
							onclick={() => (activeTab = val)}
						>
							{label}
							{#if count > 0}
								<span class="sp-td-tab-count">{count}</span>
							{/if}
						</button>
					{/each}
				</div>

				<!-- Tab content -->
				<div class="sp-td-content">

					{#if activeTab === 'columns'}
						<!-- Column header row -->
						<div class="sp-cols-header">
							<span class="sp-cols-header-label">Columns</span>
							<button
								class="sp-add-btn"
								onclick={() => (panel = { type: 'add-column' })}
							>
								+ Add column
							</button>
						</div>

						<div class="sp-cols-header-row" aria-hidden="true">
							<span class="sp-cr-ph"></span>
							<span>Name</span>
							<span>Type</span>
							<span>Nullable</span>
							<span>Default</span>
							<span></span>
							<span></span>
						</div>

						<div class="sp-cols-list">
							{#each selectedTable.columns as col (col.name)}
								<ColumnRow
									column={col}
									isPk={selectedTable.primary_key.includes(col.name)}
									onEdit={() => (panel = { type: 'alter-column', column: col })}
									onDrop={() => (panel = { type: 'drop-column', column: col })}
									onComment={() => (panel = { type: 'comment-column', column: col })}
								/>
							{/each}
						</div>

					{:else if activeTab === 'indexes'}
						<div class="sp-sub-header">
							<span class="sp-sub-label">Indexes</span>
							<button class="sp-add-btn" onclick={() => (panel = { type: 'add-index' })}>+ Add index</button>
						</div>

						{#if selectedTable.indexes.length === 0}
							<div class="sp-sub-empty">No indexes on this table.</div>
						{:else}
							<div class="sp-index-list">
								{#each selectedTable.indexes as idx (idx.name)}
									<div class="sp-index-row">
										<div class="sp-index-info">
											<span class="sp-index-name">{idx.name}</span>
											<div class="sp-index-meta">
												<code class="sp-index-method">{idx.method}</code>
												<span class="sp-index-cols">{idx.columns.join(', ')}</span>
												{#if idx.unique}<Badge variant="neutral">unique</Badge>{/if}
												{#if idx.predicate}<code class="sp-index-pred">WHERE {idx.predicate}</code>{/if}
											</div>
										</div>
										<button
											class="sp-drop-inline-btn"
											onclick={() => (panel = { type: 'drop-index', indexName: idx.name })}
											title="Drop index"
											aria-label="Drop {idx.name}"
										>Drop</button>
									</div>
								{/each}
							</div>
						{/if}

					{:else if activeTab === 'constraints'}
<div class="sp-sub-header">
<span class="sp-sub-label">Constraints</span>
<button class="sp-add-btn" onclick={() => (panel = { type: 'add-constraint' })}>+ Add constraint</button>
</div>

{#each (selectedTable.unique_constraints as Array<{ name?: string; columns?: string[] }>) as uc, i (i)}
<div class="sp-constraint-row">
<div class="sp-constraint-info">
<span class="sp-constraint-name">{uc.name ?? 'unnamed'}</span>
<Badge variant="neutral">unique</Badge>
<code class="sp-constraint-detail">{(uc.columns ?? []).join(', ')}</code>
</div>
<button class="sp-drop-inline-btn" disabled={!uc.name} onclick={() => uc.name && (panel = { type: 'drop-constraint', constraintName: uc.name })}>Drop</button>
</div>
{/each}

{#each (selectedTable.check_constraints as Array<{ name?: string; expression?: string }>) as cc, i (i)}
<div class="sp-constraint-row">
<div class="sp-constraint-info">
<span class="sp-constraint-name">{cc.name ?? 'unnamed'}</span>
<Badge variant="brand">check</Badge>
<code class="sp-constraint-detail">{cc.expression ?? ''}</code>
</div>
<button class="sp-drop-inline-btn" disabled={!cc.name} onclick={() => cc.name && (panel = { type: 'drop-constraint', constraintName: cc.name })}>Drop</button>
</div>
{/each}

{#if !selectedTable.unique_constraints.length && !selectedTable.check_constraints.length}
<div class="sp-sub-empty">No constraints on this table.</div>
{/if}

{:else if activeTab === 'fks'}
						<div class="sp-sub-header">
							<span class="sp-sub-label">Foreign Keys</span>
							<button class="sp-add-btn" onclick={() => (panel = { type: 'add-fk' })}>+ Add FK</button>
						</div>

						{#if selectedTable.foreign_keys.length === 0}
							<div class="sp-sub-empty">No foreign keys on this table.</div>
						{:else}
							{#each selectedTable.foreign_keys as fk (fk.name)}
								<div class="sp-fk-row">
									<div class="sp-fk-info">
										<span class="sp-fk-name">{fk.name}</span>
										<code class="sp-fk-path">
											{fk.columns.join(', ')} → {fk.ref_table}.{fk.ref_columns.join(', ')}
										</code>
										<div class="sp-fk-actions-text">
											<span>ON DELETE {fk.on_delete}</span>
											<span>ON UPDATE {fk.on_update}</span>
										</div>
									</div>
									<button
										class="sp-drop-inline-btn"
										onclick={() => (panel = { type: 'drop-constraint', constraintName: fk.name })}
									>Drop</button>
								</div>
							{/each}
						{/if}
					{/if}
				</div>
			</div>

		{:else if !workspace.schema.isLoading}
			<EmptyState
				title="Select a table"
				description="Choose a table from the list to inspect and edit its schema."
			>
				{#snippet icon()}
					<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="1.5"
						stroke-linecap="round" stroke-linejoin="round">
						<path d="M3 3h18v18H3z"/><path d="M3 9h18M3 15h18M9 3v18"/>
					</svg>
				{/snippet}
			</EmptyState>
		{/if}
	</div>

	<!-- ── Right: action panel ── -->
	{#if panel.type !== 'none'}
		<div class="sp-panel" class:sp-panel-danger={panel.type.startsWith('drop')}>
			<!-- Panel header -->
			<div class="sp-panel-header">
				<span class="sp-panel-title">
					{#if panel.type === 'create-table'}  Create table
					{:else if panel.type === 'add-column'} Add column to <code>{selectedTableName}</code>
					{:else if panel.type === 'alter-column'} Edit column
					{:else if panel.type === 'add-index'} Add index
					{:else if panel.type === 'add-fk'} Add foreign key
					{:else if panel.type === 'add-constraint'} Add constraint
					{:else if panel.type === 'create-enum'} Create enum
					{:else if panel.type === 'comment-table'} Table comment
					{:else if panel.type === 'comment-column'} Column comment
					{:else if panel.type === 'rename-table'} Rename table
					{:else if panel.type.startsWith('drop')} ⚠ Drop object
					{/if}
				</span>
				<button
					class="sp-panel-close"
					onclick={() => (panel = { type: 'none' })}
					aria-label="Close panel"
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
					</svg>
				</button>
			</div>

			<!-- Panel content -->
			<div class="sp-panel-body">
				{#if panel.type === 'create-table'}
					<CreateTableForm
						connectionId={connId}
						onCreated={(name) => { selectedTableName = name; afterMutation(); }}
						onCancel={() => (panel = { type: 'none' })}
					/>

				{:else if panel.type === 'add-column' && selectedTableName}
					<AddColumnForm
						connectionId={connId}
						tableName={selectedTableName}
						onAdded={afterMutation}
						onCancel={() => (panel = { type: 'none' })}
					/>

				{:else if panel.type === 'alter-column' && selectedTableName}
					<AlterColumnForm
						connectionId={connId}
						tableName={selectedTableName}
						column={panel.column}
						onAltered={afterMutation}
						onCancel={() => (panel = { type: 'none' })}
					/>

				{:else if panel.type === 'add-index' && selectedTableName}
					<IndexForm
						connectionId={connId}
						tableName={selectedTableName}
						columns={selectedTable?.columns.map(c => c.name) ?? []}
						onCreated={afterMutation}
						onCancel={() => (panel = { type: 'none' })}
					/>

				{:else if panel.type === 'add-fk' && selectedTableName}
					<ForeignKeyForm
						connectionId={connId}
						tableName={selectedTableName}
						tableColumns={selectedTable?.columns.map(c => c.name) ?? []}
						allTables={tables}
						onCreated={afterMutation}
						onCancel={() => (panel = { type: 'none' })}
					/>

				{:else if panel.type === 'add-constraint' && selectedTableName}
					<ConstraintForm
						connectionId={connId}
						tableName={selectedTableName}
						columns={selectedTable?.columns.map(c => c.name) ?? []}
						onCreated={afterMutation}
						onCancel={() => (panel = { type: 'none' })}
					/>

				{:else if panel.type === 'create-enum'}
					<EnumForm
						connectionId={connId}
						onCreated={afterMutation}
						onCancel={() => (panel = { type: 'none' })}
					/>

				{:else if panel.type === 'comment-table' && selectedTableName}
					<div class="sp-panel-section">
						<CommentEditor
							connectionId={connId}
							tableName={selectedTableName}
							currentComment={null}
							onSaved={afterMutation}
							onCancel={() => (panel = { type: 'none' })}
						/>
					</div>

				{:else if panel.type === 'comment-column' && selectedTableName}
					<div class="sp-panel-section">
						<CommentEditor
							connectionId={connId}
							tableName={selectedTableName}
							columnName={panel.column.name}
							currentComment={panel.column.comment}
							onSaved={afterMutation}
							onCancel={() => (panel = { type: 'none' })}
						/>
					</div>

				{:else if panel.type === 'rename-table' && selectedTableName}
					<div class="sp-panel-section">
						{#if renamePreview}
							<SqlPreviewPanel
								preview={renamePreview}
								title="Rename table SQL"
								applying={applyingRename}
								onApply={applyRename}
								onCancel={() => (renamePreview = null)}
							/>
						{:else}
							<div class="sp-rename-form">
								<div class="sp-rename-current">
									<span class="sp-rename-label">Current name</span>
									<code class="sp-rename-name">{selectedTableName}</code>
								</div>
								<div class="sp-rename-field">
									<label class="label" for="rename-input">New name</label>
									<input
										id="rename-input"
										type="text"
										class="input input-mono"
										bind:value={renameValue}
										onkeydown={(e) => e.key === 'Enter' && previewRename()}
									/>
								</div>
								<div class="sp-rename-actions">
									<Button variant="ghost" onclick={() => (panel = { type: 'none' })}>Cancel</Button>
									<Button variant="primary" loading={renaming} disabled={!renameValue.trim() || renameValue === selectedTableName} onclick={previewRename}>
										Preview SQL →
									</Button>
								</div>
							</div>
						{/if}
					</div>

				{:else if panel.type === 'drop-table' && selectedTableName}
					<div class="sp-panel-section">
						<DropConfirmPanel
							objectType="table"
							objectName={selectedTableName}
							{dropping}
							onConfirm={handleDropTable}
							onCancel={() => (panel = { type: 'none' })}
						/>
					</div>

				{:else if panel.type === 'drop-column' && selectedTableName}
					<div class="sp-panel-section">
						<DropConfirmPanel
							objectType="column"
							objectName={(panel as Extract<typeof panel, { type: 'drop-column' }>).column.name}
							{dropping}
							onConfirm={(cascade) => handleDropColumn((panel as Extract<typeof panel, { type: 'drop-column' }>).column, cascade)}
							onCancel={() => (panel = { type: 'none' })}
						/>
					</div>

				{:else if panel.type === 'drop-index'}
					<div class="sp-panel-section">
						<DropConfirmPanel
							objectType="index"
							objectName={panel.indexName}
							allowCascade={false}
							{dropping}
							onConfirm={() => handleDropIndex(panel.type === 'drop-index' ? panel.indexName : '')}
							onCancel={() => (panel = { type: 'none' })}
						/>
					</div>

				{:else if panel.type === 'drop-constraint'}
					<div class="sp-panel-section">
						<DropConfirmPanel
							objectType="constraint"
							objectName={panel.constraintName}
							{dropping}
							onConfirm={(cascade) => handleDropConstraint(panel.type === 'drop-constraint' ? panel.constraintName : '', cascade)}
							onCancel={() => (panel = { type: 'none' })}
						/>
					</div>

				{:else if panel.type === 'drop-enum'}
					<div class="sp-panel-section">
						<DropConfirmPanel
							objectType="enum"
							objectName={panel.enumName}
							{dropping}
							onConfirm={() => handleDropEnum(panel.type === 'drop-enum' ? panel.enumName : '')}
							onCancel={() => (panel = { type: 'none' })}
						/>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.schema-page {
		display: grid;
		grid-template-columns: 220px 1fr;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	/* When panel is open */
	.schema-page:has(.sp-panel) {
		grid-template-columns: 220px 1fr 340px;
	}

	/* ── Left list ── */
	.sp-list {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--surface);
		border-right: 1px solid var(--border);
		overflow: hidden;
	}

	.sp-list-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 12px 12px 8px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.sp-list-title {
		font-size: 0.9375rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
	}

	.sp-mode-toggle {
		display: flex;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 2px;
	}

	.sp-mode-btn {
		padding: 3px 10px;
		background: none;
		border: none;
		border-radius: calc(var(--radius-md) - 2px);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 80ms, color 80ms;
	}

	.sp-mode-btn.active { background: var(--surface); color: var(--text-primary); box-shadow: var(--shadow-xs); }

	.sp-list-actions {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 8px 10px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.sp-column-types {
		padding: 8px 10px 6px;
		border-bottom: 1px solid var(--border);
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.sp-column-types-title {
		font-size: 0.72rem;
		font-weight: 600;
		margin: 0 0 4px;
	}

	.sp-column-types-list {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.sp-column-type-chip {
		padding: 2px 6px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-xs);
		font-size: 0.7rem;
	}

	.sp-column-types-note {
		font-size: 0.67rem;
		color: var(--text-secondary);
		margin-top: 4px;
	}

	.sp-column-types-note.sp-error {
		color: var(--danger);
	}

	.sp-new-table-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		flex: 1;
		padding: 5px 10px;
		background: var(--brand);
		color: white;
		border: none;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 600;
		transition: background 100ms ease;
	}
	.sp-new-table-btn:hover { background: var(--brand-hover); }

	.sp-new-enum-btn {
		padding: 5px 10px;
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.75rem;
		color: var(--text-secondary);
		transition: background 100ms, color 100ms, border-color 100ms;
		white-space: nowrap;
	}
	.sp-new-enum-btn:hover { background: var(--surface-subtle); color: var(--text-primary); }

	.sp-refresh-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		color: var(--text-muted);
		transition: color 100ms, background 100ms;
		flex-shrink: 0;
	}
	.sp-refresh-btn:hover { color: var(--brand); background: var(--brand-subtle); }

	/* Search */
	.sp-list-search-wrap { position: relative; display: flex; align-items: center; padding: 6px 10px; border-bottom: 1px solid var(--border); flex-shrink: 0; }
	.sp-search-icon { position: absolute; left: 19px; color: var(--text-muted); pointer-events: none; }
	.sp-list-search { padding-left: 28px; font-size: 0.75rem; }

	/* Table list */
	.sp-list-body { flex: 1; overflow-y: auto; }

	.sp-tbl-skeleton { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-bottom: 1px solid var(--border); }

	.sp-table-item {
		display: flex;
		align-items: center;
		gap: 7px;
		width: 100%;
		padding: 7px 12px;
		background: none;
		border: none;
		border-bottom: 1px solid var(--border);
		cursor: pointer;
		text-align: left;
		transition: background 60ms ease;
	}
	.sp-table-item:hover { background: var(--surface-subtle); }
	.sp-table-item.active { background: var(--brand-subtle); }

	.sp-tbl-kind {
		flex-shrink: 0;
		width: 16px;
		height: 16px;
		border-radius: 3px;
		border: 1px solid color-mix(in srgb, var(--dv-table) 30%, transparent);
		background: color-mix(in srgb, var(--dv-table) 10%, transparent);
		color: var(--dv-table);
		font-size: 0.5625rem;
		font-weight: 700;
		font-family: var(--font-mono);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.sp-tbl-kind.view { color: var(--dv-relation); border-color: color-mix(in srgb, var(--dv-relation) 30%, transparent); background: color-mix(in srgb, var(--dv-relation) 10%, transparent); }

	.sp-tbl-name {
		flex: 1;
		font-size: 0.8125rem;
		font-family: var(--font-mono);
		font-weight: 500;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sp-tbl-cols {
		font-size: 0.6875rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
	}

	.sp-section-divider {
		padding: 8px 12px 4px;
		font-size: 0.5625rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-muted);
		border-top: 1px solid var(--border);
		margin-top: 4px;
	}

	.sp-enum-item {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 5px 12px;
		border-bottom: 1px solid var(--border);
	}

	.sp-enum-badge {
		width: 16px; height: 16px; border-radius: 3px;
		background: color-mix(in srgb, var(--dv-index) 12%, transparent);
		color: var(--dv-index);
		border: 1px solid color-mix(in srgb, var(--dv-index) 30%, transparent);
		font-size: 0.5625rem; font-weight: 700; font-family: var(--font-mono);
		display: flex; align-items: center; justify-content: center;
		flex-shrink: 0;
	}

	.sp-enum-name {
		flex: 1;
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-secondary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sp-enum-drop {
		background: none; border: none; font-size: 0.625rem;
		color: var(--text-muted); cursor: pointer; padding: 2px 4px;
		border-radius: var(--radius-xs); opacity: 0;
		transition: color 80ms, opacity 80ms;
	}
	.sp-enum-item:hover .sp-enum-drop { opacity: 1; }
	.sp-enum-drop:hover { color: var(--error); }

	.sp-empty-list { padding: 24px; text-align: center; }
	.sp-empty-list p { font-size: 0.75rem; color: var(--text-muted); margin: 0 0 8px; }
	.sp-new-table-btn-inline { font-size: 0.75rem; color: var(--brand); background: none; border: none; cursor: pointer; }

	/* Auto-migrate footer */
	.sp-automigrate {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 12px;
		border-top: 1px solid var(--border);
		background: var(--brand-subtle);
		flex-shrink: 0;
	}

	.sp-automigrate-hint {
		font-size: 0.625rem;
		color: var(--brand);
		opacity: 0.8;
	}


	/* ── Center detail ── */
	.sp-detail {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	/* DDL mode */
	.sp-ddl-mode { display: flex; flex-direction: column; height: 100%; }
	.sp-ddl-header { padding: 16px 20px 8px; flex-shrink: 0; }
	.sp-ddl-title { font-size: 0.9375rem; font-weight: 700; color: var(--text-primary); display: block; margin-bottom: 4px; }
	.sp-ddl-hint { font-size: 0.75rem; color: var(--text-muted); margin: 0; }
	.sp-ddl-textarea {
		flex: 1;
		padding: 12px 20px;
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		color: var(--text-primary);
		background: var(--surface);
		border: none;
		border-top: 1px solid var(--border);
		border-bottom: 1px solid var(--border);
		outline: none;
		resize: none;
		line-height: 1.7;
		tab-size: 2;
	}
	.sp-ddl-preview { padding: 16px 20px; flex-shrink: 0; }
	.sp-ddl-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 20px; flex-shrink: 0; background: var(--surface); }

	/* Table detail */
	.sp-table-detail { display: flex; flex-direction: column; height: 100%; overflow: hidden; }

	.sp-td-header {
		padding: 16px 20px 0;
		flex-shrink: 0;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
	}

	.sp-td-title-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		padding-bottom: 12px;
	}

	.sp-td-title-group {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.sp-td-name {
		font-size: 1.125rem;
		font-weight: 700;
		font-family: var(--font-mono);
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--text-primary);
	}

	.sp-td-row-count {
		font-size: 0.6875rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.sp-td-actions { display: flex; gap: 4px; }

	.sp-td-action-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--text-secondary);
		transition: background 80ms, color 80ms, border-color 80ms;
	}
	.sp-td-action-btn:hover { background: var(--surface-subtle); color: var(--text-primary); border-color: var(--border-strong); }

	.sp-td-drop-btn:hover { background: var(--error-subtle); color: var(--error); border-color: color-mix(in srgb, var(--error) 30%, transparent); }

	.sp-view-def { padding-bottom: 12px; display: flex; flex-direction: column; gap: 5px; }
	.sp-view-label { font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text-muted); }

	/* Tabs */
	.sp-td-tabs { display: flex; border-bottom: 1px solid var(--border); background: var(--surface); flex-shrink: 0; }

	.sp-td-tab {
		display: flex;
		align-items: center;
		gap: 5px;
		padding: 8px 16px;
		background: none;
		border: none;
		border-bottom: 2px solid transparent;
		cursor: pointer;
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: color 100ms, border-color 100ms;
		margin-bottom: -1px;
	}
	.sp-td-tab:hover { color: var(--text-primary); }
	.sp-td-tab.active { color: var(--brand); border-color: var(--brand); }

	.sp-td-tab-count {
		font-size: 0.6875rem;
		font-family: var(--font-mono);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 5px;
		color: var(--text-muted);
		line-height: 1.6;
	}

	/* Tab content */
	.sp-td-content {
		flex: 1;
		overflow-y: auto;
		background: var(--bg);
	}

	/* Columns tab */
	.sp-cols-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 16px 4px;
	}

	.sp-cols-header-label {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.sp-add-btn {
		font-size: 0.6875rem;
		color: var(--brand);
		background: none;
		border: none;
		cursor: pointer;
		font-weight: 500;
		transition: opacity 80ms;
		padding: 0;
	}
	.sp-add-btn:hover { opacity: 0.7; }

	.sp-cols-header-row {
		display: grid;
		grid-template-columns: 20px 1fr 120px 70px 100px 20px auto;
		gap: 8px;
		padding: 2px 12px;
		font-size: 0.5625rem;
		font-weight: 600;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.sp-cr-ph { width: 20px; }

	.sp-cols-list { display: flex; flex-direction: column; padding: 0 4px; }

	/* Sub-sections */
	.sp-sub-header { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px 6px; }
	.sp-sub-label { font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text-muted); }
	.sp-sub-empty { padding: 16px; font-size: 0.75rem; color: var(--text-muted); text-align: center; }

	.sp-index-list, .sp-constraint-row, .sp-fk-row { padding: 0 12px; }

	.sp-index-row, .sp-constraint-row, .sp-fk-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		border-radius: var(--radius-sm);
		margin: 2px 0;
	}

	.sp-index-info, .sp-constraint-info, .sp-fk-info { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
	.sp-index-name, .sp-constraint-name, .sp-fk-name { font-size: 0.8125rem; font-weight: 500; font-family: var(--font-mono); color: var(--text-primary); }
	.sp-index-meta, .sp-fk-actions-text { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
	.sp-index-method, .sp-index-pred { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--text-muted); background: none; border: none; padding: 0; }
	.sp-index-cols, .sp-constraint-detail, .sp-fk-path { font-size: 0.6875rem; color: var(--text-secondary); font-family: var(--font-mono); }
	.sp-fk-actions-text span { font-size: 0.625rem; color: var(--text-muted); }

	.sp-drop-inline-btn {
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--text-muted);
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 2px 8px;
		cursor: pointer;
		flex-shrink: 0;
		transition: color 80ms, background 80ms, border-color 80ms;
	}
	.sp-drop-inline-btn:hover { color: var(--error); background: var(--error-subtle); border-color: color-mix(in srgb, var(--error) 30%, transparent); }

	/* ── Right panel ── */
	.sp-panel {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--surface);
		border-left: 1px solid var(--border);
		animation: slide-in-right 200ms var(--ease-out);
	}

	.sp-panel-danger { background: color-mix(in srgb, var(--error) 2%, var(--surface)); }

	.sp-panel-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 12px 16px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
		background: var(--surface);
	}

	.sp-panel-title {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.sp-panel-title code {
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		background: none;
		border: none;
		padding: 0;
		font-weight: 700;
	}

	.sp-panel-close {
		background: none;
		border: none;
		padding: 4px;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-md);
		display: flex;
		transition: color 100ms, background 100ms;
	}
	.sp-panel-close:hover { color: var(--text-primary); background: var(--surface-subtle); }

	.sp-panel-body { flex: 1; overflow-y: auto; }
	.sp-panel-section { padding: 16px; }

	/* Rename form */
	.sp-rename-form { display: flex; flex-direction: column; gap: 14px; }
	.sp-rename-current { display: flex; align-items: center; gap: 8px; padding: 8px 10px; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: var(--radius-md); }
	.sp-rename-label { font-size: 0.6875rem; color: var(--text-muted); }
	.sp-rename-name { font-family: var(--font-mono); font-size: 0.8125rem; color: var(--text-primary); font-weight: 600; background: none; border: none; padding: 0; }
	.sp-rename-field { display: flex; flex-direction: column; gap: 5px; }
	.sp-rename-actions { display: flex; justify-content: flex-end; gap: 8px; }

	/* Responsive */
	@media (max-width: 1024px) {
		.schema-page { grid-template-columns: 200px 1fr !important; }
		.sp-panel { position: fixed; top: 0; right: 0; bottom: 0; width: min(340px, 90dvw); z-index: var(--z-overlay); box-shadow: var(--shadow-xl); }
	}

	@media (max-width: 768px) {
		.schema-page { grid-template-columns: 1fr !important; }
		.sp-list { position: fixed; top: 0; left: 0; bottom: 0; width: 220px; z-index: var(--z-overlay); transform: translateX(-100%); transition: transform 200ms var(--ease-out); }
	}
</style>
