<!-- src/lib/components/schema/structure/StructureConstraints.svelte -->
<script lang="ts">
	import {
		addCheckConstraint,
		addUniqueConstraint,
		dropConstraint,
		type SqlPreviewResponse
	} from '$lib/api/schema';
	import SqlPreviewPanel from '../SqlPreviewPanel.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		schemaName: string;
		tableColumns: string[];
		uniqueConstraints: { name: string; definition?: string }[];
		checkConstraints: { name: string; definition?: string }[];
		onschemachanged?: () => void;
	}

	let { connectionId, tableName, schemaName, tableColumns, uniqueConstraints, checkConstraints, onschemachanged }: Props = $props();

	// ── Add/Edit State ──
	let expandedCon = $state<string | null>(null);
	let isAdding = $state<false | 'check' | 'unique'>(false);

	let addName = $state('');
	let addExpression = $state('');
	let addUniqueCols = $state<string>('');

	// DDL
	let ddlPreview = $state<SqlPreviewResponse | null>(null);
	let applyingDdl = $state(false);
	type PendingAction =
		| { type: 'add_check'; payload: { name: string } }
		| { type: 'add_unique'; payload: { name: string } }
		| { type: 'drop'; payload: { name: string } };
	let pendingAction = $state<PendingAction | null>(null);

	// Combine constraints for listing
	const allConstraints = $derived([
		...(uniqueConstraints || []).map(c => ({ type: 'unique', name: c.name || 'unnamed', def: c.definition || '' })),
		...(checkConstraints || []).map(c => ({ type: 'check', name: c.name || 'unnamed', def: c.definition || '' }))
	]);

	function toggleExpand(conName: string) {
		if (expandedCon === conName) expandedCon = null;
		else {
			expandedCon = conName;
			isAdding = false;
		}
	}

	function startAdd(type: 'check' | 'unique') {
		isAdding = type;
		expandedCon = null;
		addName = '';
		addExpression = '';
		addUniqueCols = tableColumns[0] ?? '';
	}

	function cancel() {
		isAdding = false;
		expandedCon = null;
	}

	async function previewAddCheck() {
		if (!addExpression.trim()) return;
		try {
			const res = await addCheckConstraint(connectionId, {
				table: tableName,
				schema_name: schemaName,
				name: addName.trim() || `chk_${tableName}_custom`,
				expression: addExpression.trim(),
				dry_run: true
			});
			ddlPreview = res;
			pendingAction = { type: 'add_check', payload: { name: addName.trim() || `chk_${tableName}_custom` } };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Preview failed');
		}
	}

	async function previewAddUnique() {
		if (!addUniqueCols) return;
		try {
			const res = await addUniqueConstraint(connectionId, {
				table: tableName,
				schema_name: schemaName,
				name: addName.trim() || `unq_${tableName}_${addUniqueCols}`,
				columns: [addUniqueCols],
				dry_run: true
			});
			ddlPreview = res;
			pendingAction = { type: 'add_unique', payload: { name: addName.trim() || `unq_${tableName}_${addUniqueCols}` } };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Preview failed');
		}
	}

	async function previewDropCon(conName: string) {
		try {
			const res = await dropConstraint(connectionId, conName, {
				table: tableName,
				schema_name: schemaName,
				dry_run: true
			});
			ddlPreview = res;
			pendingAction = { type: 'drop', payload: { name: conName } };
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Drop preview failed');
		}
	}

	async function applyDdl() {
		if (!pendingAction || !ddlPreview) return;
		applyingDdl = true;
		try {
			if (pendingAction.type === 'add_check') {
				await addCheckConstraint(connectionId, {
					table: tableName, schema_name: schemaName,
					name: pendingAction.payload.name, expression: addExpression.trim(),
					dry_run: false
				});
				isAdding = false;
				toasts.success('Check constraint added');
			} else if (pendingAction.type === 'add_unique') {
				await addUniqueConstraint(connectionId, {
					table: tableName, schema_name: schemaName,
					name: pendingAction.payload.name, columns: [addUniqueCols],
					dry_run: false
				});
				isAdding = false;
				toasts.success('Unique constraint added');
			} else if (pendingAction.type === 'drop') {
				await dropConstraint(connectionId, pendingAction.payload.name, {
					table: tableName, schema_name: schemaName,
					dry_run: false, confirmed: true
				});
				expandedCon = null;
				toasts.success('Constraint dropped');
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
		<h3 class="ss-title">Constraints <span class="badge">{allConstraints.length}</span></h3>
		<div class="ss-header-actions">
			<button class="ss-add-btn" onclick={() => startAdd('unique')}>+ Add Unique</button>
			<button class="ss-add-btn" onclick={() => startAdd('check')}>+ Add Check</button>
		</div>
	</div>

	{#if isAdding === 'unique'}
		<div class="ss-expanded-box">
			<div class="ss-form-grid">
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-unq-name">Constraint Name</label>
					<input id="add-unq-name" class="ss-input" bind:value={addName} placeholder="Auto-generated if empty" />
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-unq-cols">Column</label>
					<select id="add-unq-cols" class="ss-select" bind:value={addUniqueCols}>
						{#each tableColumns as c (c)}<option value={c}>{c}</option>{/each}
					</select>
				</div>
			</div>
			<div class="ss-form-actions">
				<button class="ss-btn-cancel" onclick={cancel}>Cancel</button>
				<button class="ss-btn-save" onclick={previewAddUnique} disabled={!addUniqueCols}>Add Unique Constraint</button>
			</div>
		</div>
	{:else if isAdding === 'check'}
		<div class="ss-expanded-box">
			<div class="ss-form-grid">
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-chk-name">Constraint Name</label>
					<input id="add-chk-name" class="ss-input" bind:value={addName} placeholder="Auto-generated if empty" />
				</div>
				<div class="ss-fg-row">
					<label class="ss-fg-label" for="add-chk-expr">Expression</label>
					<textarea id="add-chk-expr" class="ss-textarea" bind:value={addExpression} placeholder="e.g. price > 0"></textarea>
				</div>
			</div>
			<div class="ss-form-actions">
				<button class="ss-btn-cancel" onclick={cancel}>Cancel</button>
				<button class="ss-btn-save" onclick={previewAddCheck} disabled={!addExpression.trim()}>Add Check Constraint</button>
			</div>
		</div>
	{/if}

	<div class="ss-list">
		{#each allConstraints as con (con.name)}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="ss-item-row" class:is-expanded={expandedCon === con.name} onclick={() => toggleExpand(con.name)}>
				<div class="ss-item-info">
					<span class="ss-col-name">{con.name}</span>
					<span class="ss-col-type">{con.type.toUpperCase()}</span>
				</div>
				<div class="ss-item-right">
					<button class="ss-btn-icon" aria-label="Expand" tabindex="-1">
						<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="transform: rotate({expandedCon === con.name ? '180deg' : '0'}); transition: transform 150ms;">
							<polyline points="6 9 12 15 18 9"></polyline>
						</svg>
					</button>
				</div>
			</div>

			{#if expandedCon === con.name}
				<div class="ss-expanded-box">
					<div class="ss-form-grid">
						<div class="ss-fg-row">
							<label class="ss-fg-label" for="view-con-def">Definition</label>
							<textarea id="view-con-def" class="ss-textarea" value={con.def} disabled></textarea>
						</div>
					</div>
					<div class="ss-form-actions space-between">
						<button class="ss-btn-danger" onclick={() => previewDropCon(con.name)}>Delete Constraint</button>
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
	.ss-header-actions { display: flex; align-items: center; gap: 8px; }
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
	.ss-fg-row { display: grid; grid-template-columns: 140px 1fr; align-items: start; gap: 16px; }
	.ss-fg-label { font-size: 0.75rem; font-weight: 500; color: var(--text-secondary); text-align: right; margin: 0; margin-top: 8px; }
	.ss-input { width: 100%; height: 32px; padding: 0 10px; font-size: 0.8125rem; font-family: var(--font-mono); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); color: var(--text-primary); }
	.ss-textarea { width: 100%; min-height: 60px; padding: 8px 10px; font-size: 0.8125rem; font-family: var(--font-mono); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); color: var(--text-primary); resize: vertical; }
	.ss-input:disabled, .ss-textarea:disabled { background: var(--surface-subtle); color: var(--text-muted); cursor: not-allowed; }
	.ss-select { width: 100%; height: 32px; padding: 0 10px; font-size: 0.8125rem; font-family: var(--font-mono); background: var(--surface-subtle); border: 1px solid var(--border); border-radius: var(--radius-md); color: var(--text-primary); cursor: pointer; outline: none; }
	.ss-select:focus, .ss-input:focus, .ss-textarea:focus { border-color: var(--brand); outline: none; }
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
