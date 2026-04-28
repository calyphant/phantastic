<!-- src/lib/components/schema/structure/StructureIndexes.svelte -->
<script lang="ts">
	import {
		createIndex,
		dropIndex,
		getIndexMethods,
		type IndexInfo,
		type SqlPreviewResponse,
		type IndexMethod,

	} from '$lib/api/schema';
	import SqlPreviewPanel from '../SqlPreviewPanel.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { onMount } from 'svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		schemaName: string;
		indexes: IndexInfo[];
		tableColumns: string[];
		onschemachanged?: () => void;
	}

	let { connectionId, tableName, schemaName, indexes, tableColumns, onschemachanged }: Props = $props();

	// ── Add/Edit State ──
	let expandedIdx = $state<string | null>(null);
	let isAdding = $state(false);

	let addName = $state('');
	let addMethod = $state('btree');
	let addColumns = $state<string>(''); // For UI simplicity, we use comma sep string or just one column
	let addUnique = $state(false);

	let methods = $state<IndexMethod[]>([]);

	// DDL
	let ddlPreview = $state<SqlPreviewResponse | null>(null);
	let applyingDdl = $state(false);
	type PendingAction =
		| { type: 'add'; payload: { name: string } }
		| { type: 'drop'; payload: { name: string } };
	let pendingAction = $state<PendingAction | null>(null);

	onMount(async () => {
		try {
			const res = await getIndexMethods();
			methods = res.index_methods;
		} catch { /* ignore */ }
	});

	function toggleExpand(idx: IndexInfo) {
		if (expandedIdx === idx.name) {
			expandedIdx = null;
		} else {
			expandedIdx = idx.name;
			isAdding = false;
		}
	}

	function startAdd() {
		isAdding = true;
		expandedIdx = null;
		addName = '';
		addMethod = 'btree';
		addColumns = tableColumns[0] ?? '';
		addUnique = false;
	}

	function cancel() {
		isAdding = false;
		expandedIdx = null;
	}

	async function previewAddIdx() {
		if (!addColumns) return;
		try {
			// Basic name gen if empty
			const idxName = addName.trim() || `idx_${tableName}_${addColumns}`;
			const res = await createIndex(connectionId, {
				table_name: tableName,
				schema_name: schemaName,
				index: {
					name: idxName,
					columns: [addColumns],
					method: addMethod,
					unique: addUnique
				},
				dry_run: true
			});
			ddlPreview = res;
			pendingAction = { type: 'add', payload: { name: idxName } };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Preview failed');
		}
	}

	async function previewDropIdx(idxName: string) {
		try {
			const res = await dropIndex(connectionId, idxName, {
				schema_name: schemaName,
				dry_run: true
			});
			ddlPreview = res;
			pendingAction = { type: 'drop', payload: { name: idxName } };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Drop preview failed');
		}
	}

	async function applyDdl() {
		if (!pendingAction || !ddlPreview) return;
		applyingDdl = true;
		try {
			if (pendingAction.type === 'add') {
				await createIndex(connectionId, {
					table_name: tableName,
					schema_name: schemaName,
					index: {
						name: pendingAction.payload.name,
						columns: [addColumns],
						method: addMethod,
						unique: addUnique
					},
					dry_run: false
				});
				isAdding = false;
				toasts.success('Index created');
			} else if (pendingAction.type === 'drop') {
				await dropIndex(connectionId, pendingAction.payload.name, {
					schema_name: schemaName,
					dry_run: false, confirmed: true
				});
				expandedIdx = null;
				toasts.success('Index dropped');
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
		<h3 class="ss-title">Indexes <span class="badge">{indexes.length}</span></h3>
		<button class="ss-add-btn" onclick={startAdd}>+ Add index</button>
	</div>

	{#if isAdding}
		<div class="ss-expanded-box">
			<div class="ss-form-grid">
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-idx-name">Name (Optional)</label>
					<input id="add-idx-name" class="ss-input" bind:value={addName} placeholder="Auto-generated if empty" />
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-idx-cols">Column</label>
					<select id="add-idx-cols" class="ss-select" bind:value={addColumns}>
						{#each tableColumns as c (c)}<option value={c}>{c}</option>{/each}
					</select>
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-idx-method">Method</label>
					<select id="add-idx-method" class="ss-select" bind:value={addMethod}>
						{#each methods as m (m.method)}<option value={m.method}>{m.method}</option>{/each}
						<option value="btree">btree</option>
						<option value="hash">hash</option>
						<option value="gin">gin</option>
						<option value="gist">gist</option>
					</select>
				</div>
				<div class="ss-fg-row">
					<span class="ss-fg-label">Unique</span>
					<label class="ss-checkbox">
						<input type="checkbox" bind:checked={addUnique} />
						Enforce unique values
					</label>
				</div>
			</div>
			<div class="ss-form-actions">
				<button class="ss-btn-cancel" onclick={cancel}>Cancel</button>
				<button class="ss-btn-save" onclick={previewAddIdx} disabled={!addColumns}>Create Index</button>
			</div>
		</div>
	{/if}

	<div class="ss-list">
		{#each indexes as idx (idx.name)}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="ss-item-row" class:is-expanded={expandedIdx === idx.name} onclick={() => toggleExpand(idx)}>
				<div class="ss-item-info">
					<span class="ss-col-name">{idx.name}</span>
					<span class="ss-col-type">ON {idx.columns.join(', ')}</span>
					{#if idx.unique}
						<span class="ss-badge-nn" title="Unique Index">UNIQUE</span>
					{/if}
				</div>
				<div class="ss-item-right">
					<button class="ss-btn-icon" aria-label="Expand" tabindex="-1">
						<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="transform: rotate({expandedIdx === idx.name ? '180deg' : '0'}); transition: transform 150ms;">
							<polyline points="6 9 12 15 18 9"></polyline>
						</svg>
					</button>
				</div>
			</div>

			{#if expandedIdx === idx.name}
				<div class="ss-expanded-box">
					<div class="ss-form-grid">
						<div class="ss-fg-row">
							<label class="ss-fg-label" for="view-idx-method">Method</label>
							<input id="view-idx-method" class="ss-input" value={idx.method} disabled />
						</div>
						<div class="ss-fg-row">
							<span class="ss-fg-label">Unique</span>
							<label class="ss-checkbox">
								<input type="checkbox" checked={idx.unique} disabled />
								Enforce unique values
							</label>
						</div>
					</div>
					<div class="ss-form-actions space-between">
						<button class="ss-btn-danger" onclick={() => previewDropIdx(idx.name)}>Delete Index</button>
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
	/* Standard Structure View Styles */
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
	.ss-badge-nn { font-size: 0.625rem; font-weight: 600; color: var(--text-secondary); border: 1px solid var(--border); background: var(--surface); padding: 1px 4px; border-radius: 2px; }
	.ss-btn-icon { background: none; border: none; color: var(--text-muted); cursor: pointer; display: flex; align-items: center; justify-content: center; }
	.ss-expanded-box { padding: 16px; background: var(--bg-body); border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 16px; }
	.ss-form-grid { display: flex; flex-direction: column; gap: 12px; max-width: 600px; }
	.ss-fg-row { display: grid; grid-template-columns: 140px 1fr; align-items: center; gap: 16px; }
	.ss-fg-label { font-size: 0.75rem; font-weight: 500; color: var(--text-secondary); text-align: right; margin: 0; }
	.ss-input { width: 100%; height: 32px; padding: 0 10px; font-size: 0.8125rem; font-family: var(--font-mono); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); color: var(--text-primary); }
	.ss-input:disabled { background: var(--surface-subtle); color: var(--text-muted); cursor: not-allowed; }
	.ss-select { width: 100%; height: 32px; padding: 0 10px; font-size: 0.8125rem; font-family: var(--font-mono); background: var(--surface-subtle); border: 1px solid var(--border); border-radius: var(--radius-md); color: var(--text-primary); cursor: pointer; outline: none; }
	.ss-select:focus { border-color: var(--brand); }
	.ss-checkbox { display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; color: var(--text-primary); cursor: pointer; }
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
