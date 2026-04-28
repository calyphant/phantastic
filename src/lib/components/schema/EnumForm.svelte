<!-- src/lib/components/schema/EnumForm.svelte -->
<script lang="ts">
	import { createEnum, type SqlPreviewResponse } from '$lib/api/schema';
	import SqlPreviewPanel from './SqlPreviewPanel.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		schemaName?: string;
		onCreated?: () => void;
		onCancel?: () => void;
	}

	let { connectionId, schemaName = 'public', onCreated, onCancel }: Props = $props();

	let enumName   = $state('');
	let values     = $state<string[]>(['', '']);
	let preview    = $state<SqlPreviewResponse | null>(null);
	let previewing = $state(false);
	let applying   = $state(false);

	function addValue() { values = [...values, '']; }
	function removeValue(i: number) { values = values.filter((_, idx) => idx !== i); }

	async function handlePreview() {
		if (!enumName.trim()) { toasts.warning('Enum name is required'); return; }
		const validVals = values.map(v => v.trim()).filter(Boolean);
		if (validVals.length < 1) { toasts.warning('Add at least one value'); return; }
		previewing = true;
		try {
			preview = await createEnum(connectionId, {
				name: enumName.trim(),
				values: validVals,
				schema_name: schemaName,
				dry_run: true
			});
		} catch (e: unknown) { toasts.error(e instanceof Error ? e.message : 'Preview failed'); }
		finally { previewing = false; }
	}

	async function handleApply() {
		applying = true;
		try {
			await createEnum(connectionId, { name: enumName.trim(), values: values.map(v => v.trim()).filter(Boolean), schema_name: schemaName, dry_run: false });
			toasts.success(`Enum "${enumName}" created`);
			onCreated?.();
		} catch (e: unknown) { toasts.error(e instanceof Error ? e.message : 'Failed'); }
		finally { applying = false; preview = null; }
	}
</script>

<div class="enum-form">
	{#if preview}
		<SqlPreviewPanel {preview} title="Create enum SQL" {applying} onApply={handleApply} onCancel={() => (preview = null)} />
	{:else}
		<div class="ef-fields">
			<Input label="Enum type name" placeholder="e.g. order_status" bind:value={enumName} class="input-mono" />

			<div class="ef-values">
				<div class="ef-values-header">
					<span class="label">Values</span>
					<button type="button" class="ef-add-val" onclick={addValue}>+ Add value</button>
				</div>
				{#each values as val, i (i)}
					<div class="ef-val-row">
						<input type="text" class="input input-mono" placeholder="value_{i + 1}" value={val}
							oninput={(e) => { const v = [...values]; v[i] = (e.target as HTMLInputElement).value; values = v; }} />
						{#if values.length > 1}
							<button type="button" class="ef-remove-val" onclick={() => removeValue(i)} aria-label="Remove value">✕</button>
						{/if}
					</div>
				{/each}
			</div>
		</div>
		<div class="ef-footer">
			{#if onCancel}<Button variant="ghost" onclick={onCancel}>Cancel</Button>{/if}
			<Button variant="primary" loading={previewing} onclick={handlePreview}>Preview SQL →</Button>
		</div>
	{/if}
</div>

<style>
	.enum-form { display: flex; flex-direction: column; }
	.ef-fields { display: flex; flex-direction: column; gap: 14px; padding: 16px; }
	.ef-values { display: flex; flex-direction: column; gap: 6px; }
	.ef-values-header { display: flex; align-items: center; justify-content: space-between; }
	.ef-add-val { font-size: 0.6875rem; color: var(--brand); background: none; border: none; cursor: pointer; padding: 0; }
	.ef-val-row { display: flex; gap: 6px; align-items: center; }
	.ef-val-row .input { flex: 1; }
	.ef-remove-val { background: none; border: none; font-size: 0.75rem; color: var(--text-muted); cursor: pointer; padding: 2px 6px; border-radius: var(--radius-xs); transition: color 80ms; }
	.ef-remove-val:hover { color: var(--error); }
	.ef-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
</style>
