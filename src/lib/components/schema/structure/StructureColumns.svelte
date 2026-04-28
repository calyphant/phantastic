<!-- src/lib/components/schema/structure/StructureColumns.svelte -->
<script lang="ts">
	import {
		addColumn,
		alterColumn,
		dropColumn,
		type AlterColumnInput,
		type ColumnInfo,
		type SqlPreviewResponse,
	} from '$lib/api/schema';
	import ColumnTypeSelect from '../ColumnTypeSelect.svelte';
	import SqlPreviewPanel from '../SqlPreviewPanel.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		schemaName: string;
		columns: ColumnInfo[];
		onschemachanged?: () => void;
	}

	let { connectionId, tableName, schemaName, columns, onschemachanged }: Props = $props();

	// ── Add Column State ──
	let isAdding = $state(false);
	let addName = $state('');
	let addType = $state('text');
	let addNullable = $state(true);
	let addDefault = $state('');

	// ── Edit State ──
	let expandedCol = $state<string | null>(null);
	let editName = $state('');
	let editType = $state('');
	let editNullable = $state(true);
	let editDefault = $state('');

	// ── DDL Preview ──
	let ddlPreview = $state<SqlPreviewResponse | null>(null);
	let applyingDdl = $state(false);
	type PendingAction =
		| { type: 'add' }
		| { type: 'alter'; payload: AlterColumnInput }
		| { type: 'drop'; payload: { column_name: string } };
	let pendingAction = $state<PendingAction | null>(null);

	function toggleExpand(col: ColumnInfo) {
		if (expandedCol === col.name) {
			expandedCol = null;
		} else {
			expandedCol = col.name;
			editName = col.name;
			editType = col.data_type;
			editNullable = col.nullable;
			editDefault = col.default ?? '';
			isAdding = false;
		}
	}

	function startAdd() {
		isAdding = true;
		expandedCol = null;
		addName = '';
		addType = 'text';
		addNullable = true;
		addDefault = '';
	}

	function cancelAdd() {
		isAdding = false;
	}

	async function previewAddCol() {
		if (!addName.trim()) { toasts.warning('Column name required'); return; }
		try {
			const res = await addColumn(connectionId, {
				table_name: tableName,
				schema_name: schemaName,
				column: {
					name: addName.trim(),
					data_type: addType,
					nullable: addNullable,
					default: addDefault.trim() || undefined,
				},
				dry_run: true
			});
			ddlPreview = res;
			pendingAction = { type: 'add' };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Preview failed');
		}
	}

	async function previewAlterCol() {
		if (!editName.trim()) { toasts.warning('Column name required'); return; }
		if (!expandedCol) return;
		
		const original = columns.find(c => c.name === expandedCol);
		if (!original) return;

		// Build change payload
		const patch: AlterColumnInput = {
			table_name: tableName,
			column_name: expandedCol,
			schema_name: schemaName,
			dry_run: true
		};

		let hasChanges = false;
		if (editName.trim() !== original.name) { patch.new_name = editName.trim(); hasChanges = true; }
		if (editType !== original.data_type) { patch.new_type = editType; hasChanges = true; }
		if (editNullable !== original.nullable) { patch.set_nullable = editNullable; hasChanges = true; }
		
		const newDef = editDefault.trim();
		const oldDef = original.default ?? '';
		if (newDef !== oldDef) {
			if (!newDef) { patch.drop_default = true; hasChanges = true; }
			else { patch.set_default = newDef; hasChanges = true; }
		}

		if (!hasChanges) { toasts.info('No changes to apply'); return; }

		try {
			const res = await alterColumn(connectionId, { ...patch, dry_run: true });
			ddlPreview = res;
			pendingAction = { type: 'alter', payload: { ...patch, dry_run: false } };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Preview failed');
		}
	}

	async function previewDropCol(colName: string) {
		try {
			const res = await dropColumn(connectionId, {
				table_name: tableName,
				column_name: colName,
				schema_name: schemaName,
				dry_run: true
			});
			ddlPreview = res;
			pendingAction = { type: 'drop', payload: { column_name: colName } };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Drop preview failed');
		}
	}

	async function applyDdl() {
		if (!pendingAction || !ddlPreview) return;
		applyingDdl = true;
		try {
			if (pendingAction.type === 'add') {
				await addColumn(connectionId, {
					table_name: tableName, schema_name: schemaName,
					column: { name: addName.trim(), data_type: addType, nullable: addNullable, default: addDefault.trim() || undefined },
					dry_run: false
				});
				isAdding = false;
				toasts.success(`Column "${addName}" added`);
			} else if (pendingAction.type === 'alter') {
				await alterColumn(connectionId, pendingAction.payload);
				expandedCol = null;
				toasts.success('Column altered successfully');
			} else if (pendingAction.type === 'drop') {
				await dropColumn(connectionId, {
					table_name: tableName,
					column_name: pendingAction.payload.column_name,
					schema_name: schemaName,
					dry_run: false,
					confirmed: true
				});
				if (expandedCol === pendingAction.payload.column_name) expandedCol = null;
				toasts.success(`Column "${pendingAction.payload.column_name}" dropped`);
			}
			onschemachanged?.();
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Failed to apply DDL');
		} finally {
			applyingDdl = false;
			ddlPreview = null;
			pendingAction = null;
		}
	}
</script>

<div class="struct-section">
	<div class="ss-header">
		<h3 class="ss-title">Columns <span class="badge">{columns.length}</span></h3>
		<button class="ss-add-btn" onclick={startAdd}>+ Add column</button>
	</div>

	{#if isAdding}
		<div class="ss-expanded-box">
			<div class="ss-form-grid">
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-col-name">Name</label>
					<input id="add-col-name" class="ss-input" bind:value={addName} placeholder="column_name" />
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-col-type">Type</label>
					<ColumnTypeSelect value={addType} onchange={(t) => addType = t} />
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-col-def">Default</label>
					<input id="add-col-def" class="ss-input" bind:value={addDefault} placeholder="e.g. NOW()" />
				</div>
				<div class="ss-fg-row">
					<span class="ss-fg-label">Nullable</span>
					<label class="ss-checkbox">
						<input type="checkbox" bind:checked={addNullable} />
						Allow null values
					</label>
				</div>
			</div>
			<div class="ss-form-actions">
				<button class="ss-btn-cancel" onclick={cancelAdd}>Cancel</button>
				<button class="ss-btn-save" onclick={previewAddCol} disabled={!addName.trim()}>Add Column</button>
			</div>
		</div>
	{/if}

	<div class="ss-list">
		{#each columns as col (col.name)}
			<!-- Row Header -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="ss-item-row" class:is-expanded={expandedCol === col.name} onclick={() => toggleExpand(col)}>
				<div class="ss-item-info">
					<span class="ss-col-name">{col.name}</span>
					<span class="ss-col-type">{col.data_type}</span>
					{#if col.is_primary_key}
						<span class="ss-badge-pk" title="Primary Key">PK</span>
					{/if}
					{#if !col.nullable}
						<span class="ss-badge-nn" title="Not Null">NN</span>
					{/if}
				</div>
				<div class="ss-item-right">
					<button class="ss-btn-icon" aria-label="Expand" tabindex="-1">
						<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="transform: rotate({expandedCol === col.name ? '180deg' : '0'}); transition: transform 150ms;">
							<polyline points="6 9 12 15 18 9"></polyline>
						</svg>
					</button>
				</div>
			</div>

			<!-- Expanded Editor -->
			{#if expandedCol === col.name}
				<div class="ss-expanded-box">
					<div class="ss-form-grid">
						<div class="ss-fg-row">
							<label class="ss-fg-label" for="edit-col-name">Name</label>
							<input id="edit-col-name" class="ss-input" bind:value={editName} />
						</div>
						<div class="ss-fg-row">
							<label class="ss-fg-label" for="edit-col-type">Type</label>
							<ColumnTypeSelect value={editType} onchange={(t) => editType = t} />
						</div>
						<div class="ss-fg-row">
							<label class="ss-fg-label" for="edit-col-def">Default</label>
							<input id="edit-col-def" class="ss-input" bind:value={editDefault} placeholder="No default" />
						</div>
						<div class="ss-fg-row">
							<span class="ss-fg-label">Nullable</span>
							<label class="ss-checkbox">
								<input type="checkbox" bind:checked={editNullable} />
								Allow null values
							</label>
						</div>
					</div>
					<div class="ss-form-actions space-between">
						<button class="ss-btn-danger" onclick={() => previewDropCol(col.name)}>Delete Column</button>
						<div class="ss-form-actions-right">
							<button class="ss-btn-cancel" onclick={() => expandedCol = null}>Cancel</button>
							<button class="ss-btn-save" onclick={previewAlterCol}>Save Changes</button>
						</div>
					</div>
				</div>
			{/if}
		{/each}
	</div>
</div>

{#if ddlPreview}
	<SqlPreviewPanel
		preview={ddlPreview}
		title="Review changes"
		applying={applyingDdl}
		onApply={applyDdl}
		onCancel={() => { ddlPreview = null; pendingAction = null; }}
	/>
{/if}

<style>
	.struct-section {
		display: flex; flex-direction: column;
		background: var(--surface);
		border-radius: var(--radius-md);
		border: 1px solid var(--border);
		overflow: hidden; margin-bottom: 24px;
	}

	.ss-header {
		display: flex; align-items: center; justify-content: space-between;
		padding: 12px 16px; background: var(--surface-subtle);
		border-bottom: 1px solid var(--border);
	}
	.ss-title {
		font-size: 0.8125rem; font-weight: 600; color: var(--text-primary);
		margin: 0; display: flex; align-items: center; gap: 8px;
	}
	.badge {
		background: var(--border-strong); color: var(--text-secondary);
		padding: 2px 6px; border-radius: 999px; font-size: 0.6875rem; font-weight: 500;
	}
	.ss-add-btn {
		font-size: 0.75rem; font-weight: 500; color: var(--brand);
		background: none; border: none; cursor: pointer; padding: 4px 8px;
		border-radius: var(--radius-sm); transition: background 150ms;
	}
	.ss-add-btn:hover { background: color-mix(in srgb, var(--brand) 10%, transparent); }

	.ss-list { display: flex; flex-direction: column; }

	.ss-item-row {
		display: flex; align-items: center; justify-content: space-between;
		padding: 10px 16px; cursor: pointer; border-bottom: 1px solid var(--border);
		transition: background 150ms;
	}
	.ss-item-row:last-child { border-bottom: none; }
	.ss-item-row:hover { background: var(--surface-subtle); }
	.ss-item-row.is-expanded { background: var(--surface-subtle); border-bottom-color: transparent; }

	.ss-item-info { display: flex; align-items: center; gap: 12px; }
	.ss-col-name { font-size: 0.8125rem; font-weight: 500; color: var(--text-primary); font-family: var(--font-mono); }
	.ss-col-type { font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono); }
	
	.ss-badge-pk { font-size: 0.625rem; font-weight: 700; color: #EAB308; border: 1px solid #EAB30840; background: #EAB30815; padding: 1px 4px; border-radius: 2px; }
	.ss-badge-nn { font-size: 0.625rem; font-weight: 600; color: var(--text-secondary); border: 1px solid var(--border); background: var(--surface); padding: 1px 4px; border-radius: 2px; }

	.ss-btn-icon { background: none; border: none; color: var(--text-muted); cursor: pointer; display: flex; align-items: center; justify-content: center; }

	.ss-expanded-box {
		padding: 16px; background: var(--bg-body); border-bottom: 1px solid var(--border);
		display: flex; flex-direction: column; gap: 16px;
	}

	.ss-form-grid {
		display: flex; flex-direction: column; gap: 12px; max-width: 600px;
	}

	.ss-fg-row {
		display: grid; grid-template-columns: 140px 1fr; align-items: center; gap: 16px;
	}
	.ss-fg-label {
		font-size: 0.75rem; font-weight: 500; color: var(--text-secondary); text-align: right; margin: 0;
	}
	.ss-input {
		width: 100%; height: 32px; padding: 0 10px; font-size: 0.8125rem;
		font-family: var(--font-mono); background: var(--surface);
		border: 1px solid var(--border); border-radius: var(--radius-md);
		color: var(--text-primary);
	}
	.ss-input:focus { outline: none; border-color: var(--brand); box-shadow: 0 0 0 2px color-mix(in srgb, var(--brand) 20%, transparent); }

	.ss-checkbox {
		display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; color: var(--text-primary); cursor: pointer;
	}

	.ss-form-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 8px; }
	.ss-form-actions.space-between { justify-content: space-between; }
	.ss-form-actions-right { display: flex; align-items: center; gap: 8px; }

	.ss-btn-cancel {
		font-size: 0.75rem; font-weight: 500; color: var(--text-secondary);
		background: none; border: 1px solid var(--border); cursor: pointer; padding: 6px 14px; border-radius: var(--radius-md);
	}
	.ss-btn-cancel:hover { background: var(--surface-subtle); }

	.ss-btn-save {
		font-size: 0.75rem; font-weight: 600; color: white;
		background: var(--brand); border: 1px solid var(--brand); cursor: pointer; padding: 6px 14px; border-radius: var(--radius-md);
	}
	.ss-btn-save:hover:not(:disabled) { background: var(--brand-hover); }
	.ss-btn-save:disabled { opacity: 0.5; cursor: not-allowed; }

	.ss-btn-danger {
		font-size: 0.75rem; font-weight: 500; color: var(--error);
		background: none; border: 1px solid var(--border); cursor: pointer; padding: 6px 14px; border-radius: var(--radius-md);
	}
	.ss-btn-danger:hover { background: var(--error-subtle); color: var(--error); border-color: color-mix(in srgb, var(--error) 30%, transparent); }
</style>
