<!-- src/lib/components/schema/structure/StructureForeignKeys.svelte -->
<script lang="ts">

	import {
		addForeignKey,
		dropConstraint,
		type ForeignKey,
		type SqlPreviewResponse,
		type FKAction,
		type TableInfo
	} from '$lib/api/schema';
	import SqlPreviewPanel from '../SqlPreviewPanel.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		schemaName: string;
		foreignKeys: ForeignKey[];
		allTables: TableInfo[];
		onschemachanged?: () => void;
	}

	let { connectionId, tableName, schemaName, foreignKeys, allTables, onschemachanged }: Props = $props();

	const FK_ACTIONS: FKAction[] = ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT'];

	// ── Add/Edit State ──
	let expandedFk = $state<string | null>(null);
	let isAdding = $state(false);

	let refSchemaOverride = $state<string | null>(null);
	let refSchema = $derived(refSchemaOverride ?? schemaName);
	let refTable = $state('');
	let localCols = $state<string>(''); // For UI simplicity, comma sep
	let refCols = $state<string>('');
	let onDelete = $state<FKAction>('NO ACTION');
	let onUpdate = $state<FKAction>('NO ACTION');

	// DDL
	let ddlPreview = $state<SqlPreviewResponse | null>(null);
	let applyingDdl = $state(false);
	type PendingAction =
		| { type: 'add' }
		| { type: 'drop'; payload: { constraint_name: string } };
	let pendingAction = $state<PendingAction | null>(null);

	// Schema list
	const schemas = $derived([...new Set(allTables.map(t => t.schema))]);
	const tablesInSchema = $derived(allTables.filter(t => t.schema === refSchema));
	
	const currentTableInfo = $derived(allTables.find(t => t.name === tableName && t.schema === schemaName));
	const localAvailableCols = $derived(currentTableInfo?.columns.map(c => c.name) ?? []);

	const selectedRefTableInfo = $derived(allTables.find(t => t.name === refTable && t.schema === refSchema));
	const refAvailableCols = $derived(selectedRefTableInfo?.columns.map(c => c.name) ?? []);

	// Auto-select first table/col when changing schema
	$effect(() => {
		if (tablesInSchema.length > 0 && !tablesInSchema.find(t => t.name === refTable)) {
			refTable = tablesInSchema[0].name;
		}
	});
	$effect(() => {
		if (refAvailableCols.length > 0 && !refAvailableCols.includes(refCols)) {
			refCols = refAvailableCols[0];
		}
	});
	$effect(() => {
		if (localAvailableCols.length > 0 && !localAvailableCols.includes(localCols) && isAdding) {
			localCols = localAvailableCols[0];
		}
	});

	function toggleExpand(fk: ForeignKey) {
		if (expandedFk === fk.name) {
			expandedFk = null;
		} else {
			expandedFk = fk.name;
			refSchemaOverride = null; // resets to prop schemaName
			refTable = fk.ref_table;
			localCols = fk.columns.join(', ');
			refCols = fk.ref_columns.join(', ');
			onDelete = (fk.on_delete as FKAction) ?? 'NO ACTION';
			onUpdate = (fk.on_update as FKAction) ?? 'NO ACTION';
			isAdding = false;
		}
	}

	function startAdd() {
		isAdding = true;
		expandedFk = null;
		refSchemaOverride = null;
		refTable = tablesInSchema[0]?.name ?? '';
		localCols = localAvailableCols[0] ?? '';
		refCols = refAvailableCols[0] ?? '';
		onDelete = 'NO ACTION';
		onUpdate = 'NO ACTION';
	}

	function cancel() {
		isAdding = false;
		expandedFk = null;
	}

	async function previewAddFk() {
		if (!localCols || !refTable || !refCols) return;
		try {
			const res = await addForeignKey(connectionId, {
				table: tableName,
				name: `fk_${tableName}_${localCols}_${refTable}`, // simplified generated name
				columns: [localCols],
				ref_table: refTable,
				ref_columns: [refCols],
				on_delete: onDelete,
				on_update: onUpdate,
				schema_name: schemaName,
				dry_run: true
			});
			ddlPreview = res;
			pendingAction = { type: 'add' };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Preview failed');
		}
	}

	async function previewDropFk(fkName: string) {
		try {
			const res = await dropConstraint(connectionId, fkName, {
				table: tableName,
				schema_name: schemaName,
				dry_run: true
			});
			ddlPreview = res;
			pendingAction = { type: 'drop', payload: { constraint_name: fkName } };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Drop preview failed');
		}
	}

	async function applyDdl() {
		if (!pendingAction || !ddlPreview) return;
		applyingDdl = true;
		try {
			if (pendingAction.type === 'add') {
				await addForeignKey(connectionId, {
					table: tableName, schema_name: schemaName,
					name: `fk_${tableName}_${localCols}_${refTable}`,
					columns: [localCols], ref_table: refTable, ref_columns: [refCols],
					on_delete: onDelete, on_update: onUpdate,
					dry_run: false
				});
				isAdding = false;
				toasts.success('Foreign key added');
			} else if (pendingAction.type === 'drop') {
				await dropConstraint(connectionId, pendingAction.payload.constraint_name, {
					table: tableName, schema_name: schemaName,
					dry_run: false, confirmed: true
				});
				expandedFk = null;
				toasts.success(`Foreign key dropped`);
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
		<h3 class="ss-title">Foreign Keys <span class="badge">{foreignKeys.length}</span></h3>
		<button class="ss-add-btn" onclick={startAdd}>+ Add foreign key</button>
	</div>

	{#if isAdding}
		<div class="ss-expanded-box">
			<div class="ss-form-grid">
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-fk-local">Local Column</label>
					<select id="add-fk-local" class="ss-select" bind:value={localCols}>
						{#each localAvailableCols as c (c)}<option value={c}>{c}</option>{/each}
					</select>
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-fk-schema">Ref Schema</label>
					<select id="add-fk-schema" class="ss-select" value={refSchema} onchange={e => refSchemaOverride = e.currentTarget.value}>
						{#each schemas as s (s)}<option value={s}>{s}</option>{/each}
					</select>
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-fk-table">Ref Table</label>
					<select id="add-fk-table" class="ss-select" bind:value={refTable}>
						{#each tablesInSchema as t (t.name)}<option value={t.name}>{t.name}</option>{/each}
					</select>
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-fk-col">Ref Column</label>
					<select id="add-fk-col" class="ss-select" bind:value={refCols}>
						{#each refAvailableCols as c (c)}<option value={c}>{c}</option>{/each}
					</select>
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-fk-ondelete">ON DELETE</label>
					<select id="add-fk-ondelete" class="ss-select" bind:value={onDelete}>
						{#each FK_ACTIONS as a (a)}<option value={a}>{a}</option>{/each}
					</select>
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-fk-onupdate">ON UPDATE</label>
					<select id="add-fk-onupdate" class="ss-select" bind:value={onUpdate}>
						{#each FK_ACTIONS as a (a)}<option value={a}>{a}</option>{/each}
					</select>
				</div>
			</div>
			<div class="ss-form-actions">
				<button class="ss-btn-cancel" onclick={cancel}>Cancel</button>
				<button class="ss-btn-save" onclick={previewAddFk} disabled={!localCols || !refTable || !refCols}>Add Foreign Key</button>
			</div>
		</div>
	{/if}

	<div class="ss-list">
		{#each foreignKeys as fk (fk.name)}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="ss-item-row" class:is-expanded={expandedFk === fk.name} onclick={() => toggleExpand(fk)}>
				<div class="ss-item-info">
					<span class="ss-col-name" style="font-family: var(--font-sans);">{fk.name}</span>
					<span class="ss-col-type">({fk.columns.join(', ')}) → {fk.ref_table}({fk.ref_columns.join(', ')})</span>
				</div>
				<div class="ss-item-right">
					<button class="ss-btn-icon" aria-label="Expand" tabindex="-1">
						<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="transform: rotate({expandedFk === fk.name ? '180deg' : '0'}); transition: transform 150ms;">
							<polyline points="6 9 12 15 18 9"></polyline>
						</svg>
					</button>
				</div>
			</div>

			{#if expandedFk === fk.name}
				<div class="ss-expanded-box">
					<div class="ss-form-grid">
						<div class="ss-fg-row">
							<label class="ss-fg-label" for="edit-fk-local">Local Column</label>
							<input id="edit-fk-local" class="ss-input" value={localCols} disabled />
						</div>
						<div class="ss-fg-row">
							<label class="ss-fg-label" for="edit-fk-table">Ref Table</label>
							<input id="edit-fk-table" class="ss-input" value={refTable} disabled />
						</div>
						<div class="ss-fg-row">
							<label class="ss-fg-label" for="edit-fk-col">Ref Column</label>
							<input id="edit-fk-col" class="ss-input" value={refCols} disabled />
						</div>
						<div class="ss-fg-row">
							<label class="ss-fg-label" for="edit-fk-ondelete">ON DELETE</label>
							<input id="edit-fk-ondelete" class="ss-input" value={onDelete} disabled />
						</div>
					</div>
					<div class="ss-form-actions space-between">
						<button class="ss-btn-danger" onclick={() => previewDropFk(fk.name)}>Delete Foreign Key</button>
						<div class="ss-form-actions-right">
							<button class="ss-btn-cancel" onclick={cancel}>Close</button>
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
	/* Re-uses same structural CSS variables as StructureColumns, assuming global layout logic */
	.struct-section { display: flex; flex-direction: column; background: var(--surface); border-radius: var(--radius-md); border: 1px solid var(--border); overflow: hidden; margin-bottom: 24px; }
	.ss-header { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; background: var(--surface-subtle); border-bottom: 1px solid var(--border); }
	.ss-title { font-size: 0.8125rem; font-weight: 600; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px; }
	.badge { background: var(--border-strong); color: var(--text-secondary); padding: 2px 6px; border-radius: 999px; font-size: 0.6875rem; font-weight: 500; }
	.ss-add-btn { font-size: 0.75rem; font-weight: 500; color: var(--brand); background: none; border: none; cursor: pointer; padding: 4px 8px; border-radius: var(--radius-sm); transition: background 150ms; }
	.ss-add-btn:hover { background: color-mix(in srgb, var(--brand) 10%, transparent); }
	.ss-list { display: flex; flex-direction: column; }
	.ss-item-row { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; cursor: pointer; border-bottom: 1px solid var(--border); transition: background 150ms; }
	.ss-item-row:last-child { border-bottom: none; }
	.ss-item-row:hover { background: var(--surface-subtle); }
	.ss-item-row.is-expanded { background: var(--surface-subtle); border-bottom-color: transparent; }
	.ss-item-info { display: flex; align-items: center; gap: 12px; }
	.ss-col-name { font-size: 0.8125rem; font-weight: 500; color: var(--text-primary); font-family: var(--font-mono); }
	.ss-col-type { font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono); }
	.ss-btn-icon { background: none; border: none; color: var(--text-muted); cursor: pointer; display: flex; align-items: center; justify-content: center; }
	.ss-expanded-box { padding: 16px; background: var(--bg-body); border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 16px; }
	.ss-form-grid { display: flex; flex-direction: column; gap: 12px; max-width: 600px; }
	.ss-fg-row { display: grid; grid-template-columns: 140px 1fr; align-items: center; gap: 16px; }
	.ss-fg-label { font-size: 0.75rem; font-weight: 500; color: var(--text-secondary); text-align: right; margin: 0; }
	.ss-input { width: 100%; height: 32px; padding: 0 10px; font-size: 0.8125rem; font-family: var(--font-mono); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); color: var(--text-primary); }
	.ss-input:disabled { background: var(--surface-subtle); color: var(--text-muted); cursor: not-allowed; }
	.ss-select { width: 100%; height: 32px; padding: 0 10px; font-size: 0.8125rem; font-family: var(--font-mono); background: var(--surface-subtle); border: 1px solid var(--border); border-radius: var(--radius-md); color: var(--text-primary); cursor: pointer; outline: none; }
	.ss-select:focus { border-color: var(--brand); }
	.ss-form-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 8px; }
	.ss-form-actions.space-between { justify-content: space-between; }
	.ss-form-actions-right { display: flex; align-items: center; gap: 8px; }
	.ss-btn-cancel { font-size: 0.75rem; font-weight: 500; color: var(--text-secondary); background: none; border: 1px solid var(--border); cursor: pointer; padding: 6px 14px; border-radius: var(--radius-md); }
	.ss-btn-cancel:hover { background: var(--surface-subtle); }
	.ss-btn-save { font-size: 0.75rem; font-weight: 600; color: white; background: var(--brand); border: 1px solid var(--brand); cursor: pointer; padding: 6px 14px; border-radius: var(--radius-md); }
	.ss-btn-save:hover:not(:disabled) { background: var(--brand-hover); }
	.ss-btn-save:disabled { opacity: 0.5; cursor: not-allowed; }
	.ss-btn-danger { font-size: 0.75rem; font-weight: 500; color: var(--error); background: none; border: 1px solid var(--border); cursor: pointer; padding: 6px 14px; border-radius: var(--radius-md); }
	.ss-btn-danger:hover { background: var(--error-subtle); color: var(--error); border-color: color-mix(in srgb, var(--error) 30%, transparent); }
</style>
