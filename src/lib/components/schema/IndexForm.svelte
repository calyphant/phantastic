<!-- src/lib/components/schema/IndexForm.svelte -->
<script lang="ts">
	import { createIndex, getIndexMethods, type SqlPreviewResponse } from '$lib/api/schema';
	import SqlPreviewPanel from './SqlPreviewPanel.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { onMount } from 'svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		columns: string[];
		schemaName?: string;
		onCreated?: () => void;
		onCancel?: () => void;
	}

	let { connectionId, tableName, columns, schemaName = 'public', onCreated, onCancel }: Props = $props();

	let indexName    = $state('');
	let selectedCols = $state<string[]>([]);
	let unique       = $state(false);
	let method       = $state('btree');
	let predicate    = $state('');
	let methods      = $state<string[]>(['btree', 'hash', 'gin', 'gist', 'brin']);
	let preview      = $state<SqlPreviewResponse | null>(null);
	let previewing   = $state(false);
	let applying     = $state(false);

	$effect(() => {
		if (columns.length > 0 && selectedCols.length === 0) {
			selectedCols = [columns[0]];
		}
	});

	// Auto-generate name
	$effect(() => {
		const cols = selectedCols.filter(Boolean).join('_');
		if (!indexName) indexName = `idx_${tableName}_${cols}`;
	});

	onMount(async () => {
		try {
			const res = await getIndexMethods();
			methods = res.index_methods.map(m => m.method);
		} catch { /* use defaults */ }
	});

	function addCol() {
		const unused = columns.find(c => !selectedCols.includes(c));
		if (unused) selectedCols = [...selectedCols, unused];
	}

	function removeCol(i: number) {
		selectedCols = selectedCols.filter((_, idx) => idx !== i);
	}

	async function handlePreview() {
		if (!indexName.trim()) { toasts.warning('Index name is required'); return; }
		if (!selectedCols.some(Boolean)) { toasts.warning('Select at least one column'); return; }
		previewing = true;
		try {
			preview = await createIndex(connectionId, {
				table_name: tableName,
				schema_name: schemaName,
				index: {
					name: indexName.trim(),
					columns: selectedCols.filter(Boolean),
					unique,
					method,
					predicate: predicate.trim() || null,
				},
				dry_run: true,
			});
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Preview failed');
		} finally {
			previewing = false;
		}
	}

	async function handleApply() {
		applying = true;
		try {
			await createIndex(connectionId, {
				table_name: tableName,
				schema_name: schemaName,
				index: {
					name: indexName.trim(),
					columns: selectedCols.filter(Boolean),
					unique,
					method,
					predicate: predicate.trim() || null,
				},
				dry_run: false,
			});
			toasts.success(`Index "${indexName}" created`);
			onCreated?.();
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Failed to create index');
		} finally {
			applying = false;
			preview = null;
		}
	}
</script>

<div class="index-form">
	{#if preview}
		<SqlPreviewPanel {preview} title="Create index SQL" {applying} onApply={handleApply} onCancel={() => (preview = null)} />
	{:else}
		<div class="if-fields">
			<Input label="Index name" bind:value={indexName} class="input-mono" />

			<div class="if-cols">
				<div class="if-field-header">
					<span class="label">Columns</span>
					<button type="button" class="if-add-btn" onclick={addCol} disabled={selectedCols.length >= columns.length}>+ Add column</button>
				</div>
				{#each selectedCols as col, i (i)}
					<div class="if-col-row">
						<select class="input" value={col} onchange={(e) => { const v = [...selectedCols]; v[i] = (e.target as HTMLSelectElement).value; selectedCols = v; }}>
							{#each columns as c (c)}
								<option value={c}>{c}</option>
							{/each}
						</select>
						{#if selectedCols.length > 1}
							<button type="button" class="if-remove-btn" onclick={() => removeCol(i)} aria-label="Remove">✕</button>
						{/if}
					</div>
				{/each}
			</div>

			<div class="if-row">
				<div class="if-field">
					<label class="label" for="index-method">Method</label>
					<select id="index-method" class="input" bind:value={method}>
						{#each methods as m (m)}<option value={m}>{m}</option>{/each}
					</select>
				</div>
				<label class="if-check">
					<input type="checkbox" bind:checked={unique} />
					<span>Unique</span>
				</label>
			</div>

			<Input label="WHERE predicate (optional)" placeholder="e.g. deleted_at IS NULL" bind:value={predicate} class="input-mono" />
		</div>

		<div class="if-footer">
			{#if onCancel}<Button variant="ghost" onclick={onCancel}>Cancel</Button>{/if}
			<Button variant="primary" loading={previewing} onclick={handlePreview}>Preview SQL →</Button>
		</div>
	{/if}
</div>

<style>
	.index-form { display: flex; flex-direction: column; }
	.if-fields { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
	.if-cols { display: flex; flex-direction: column; gap: 6px; }
	.if-field-header { display: flex; align-items: center; justify-content: space-between; }
	.if-add-btn { font-size: 0.6875rem; color: var(--brand); background: none; border: none; cursor: pointer; padding: 0; }
	.if-add-btn:disabled { opacity: 0.4; cursor: not-allowed; }
	.if-col-row { display: flex; gap: 6px; align-items: center; }
	.if-col-row .input { flex: 1; font-family: var(--font-mono); }
	.if-remove-btn { background: none; border: none; font-size: 0.75rem; color: var(--text-muted); cursor: pointer; padding: 2px 5px; border-radius: var(--radius-xs); transition: color 80ms; }
	.if-remove-btn:hover { color: var(--error); }
	.if-row { display: grid; grid-template-columns: 1fr auto; gap: 12px; align-items: end; }
	.if-field { display: flex; flex-direction: column; gap: 5px; }
	.if-check { display: flex; align-items: center; gap: 6px; font-size: 0.8125rem; color: var(--text-secondary); cursor: pointer; padding-bottom: 8px; white-space: nowrap; }
	.if-check input { accent-color: var(--brand); }
	.if-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
</style>
