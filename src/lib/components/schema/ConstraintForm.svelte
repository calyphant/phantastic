<!-- src/lib/components/schema/ConstraintForm.svelte -->
<script lang="ts">
	import { addCheckConstraint, addUniqueConstraint, type SqlPreviewResponse } from '$lib/api/schema';
	import SqlPreviewPanel from './SqlPreviewPanel.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		columns: string[];
		schemaName?: string;
		onCreated?: () => void;
		onCancel?: () => void;
	}

	let { connectionId, tableName, columns, schemaName = 'public', onCreated, onCancel }: Props = $props();

	type ConstraintType = 'check' | 'unique';
	let type       = $state<ConstraintType>('check');
	let name       = $state('');
	let expression = $state('');
	let uniqueCols = $state<string[]>([]);
	let preview    = $state<SqlPreviewResponse | null>(null);
	let previewing = $state(false);
	let applying   = $state(false);

	$effect(() => {
		if (columns.length > 0 && uniqueCols.length === 0) {
			uniqueCols = [columns[0]];
		}
		name = type === 'check' ? `chk_${tableName}_` : `uq_${tableName}_${uniqueCols[0] ?? ''}`;
	});

	async function handlePreview() {
		previewing = true;
		try {
			if (type === 'check') {
				preview = await addCheckConstraint(connectionId, { table: tableName, name: name.trim(), expression: expression.trim(), schema_name: schemaName, dry_run: true });
			} else {
				preview = await addUniqueConstraint(connectionId, { table: tableName, name: name.trim(), columns: uniqueCols.filter(Boolean), schema_name: schemaName, dry_run: true });
			}
		} catch (e: unknown) { toasts.error(e instanceof Error ? e.message : 'Preview failed'); }
		finally { previewing = false; }
	}

	async function handleApply() {
		applying = true;
		try {
			if (type === 'check') {
				await addCheckConstraint(connectionId, { table: tableName, name: name.trim(), expression: expression.trim(), schema_name: schemaName, dry_run: false });
			} else {
				await addUniqueConstraint(connectionId, { table: tableName, name: name.trim(), columns: uniqueCols.filter(Boolean), schema_name: schemaName, dry_run: false });
			}
			toasts.success('Constraint added');
			onCreated?.();
		} catch (e: unknown) { toasts.error(e instanceof Error ? e.message : 'Failed'); }
		finally { applying = false; preview = null; }
	}
</script>

<div class="constraint-form">
	{#if preview}
		<SqlPreviewPanel {preview} title="Add constraint SQL" {applying} onApply={handleApply} onCancel={() => (preview = null)} />
	{:else}
		<div class="cf-fields">
			<div class="cf-type-tabs">
				<button class="cf-tab" class:active={type === 'check'} onclick={() => (type = 'check')}>CHECK</button>
				<button class="cf-tab" class:active={type === 'unique'} onclick={() => (type = 'unique')}>UNIQUE</button>
			</div>

			<Input label="Constraint name" bind:value={name} class="input-mono" />

			{#if type === 'check'}
				<Input label="Expression" placeholder="e.g. price > 0" bind:value={expression} class="input-mono" />
			{:else}
				<div class="cf-field">
					<label class="label" for="constraint-cols">Columns</label>
					{#each uniqueCols as col, i (i)}
						<div class="cf-col-row">
							<select id={i === 0 ? 'constraint-cols' : undefined} class="input" value={col} onchange={(e) => { const v = [...uniqueCols]; v[i] = (e.target as HTMLSelectElement).value; uniqueCols = v; }}>
								{#each columns as c (c)}<option value={c}>{c}</option>{/each}
							</select>
							{#if uniqueCols.length > 1}
								<button type="button" class="cf-remove" onclick={() => (uniqueCols = uniqueCols.filter((_, j) => j !== i))}>✕</button>
							{/if}
						</div>
					{/each}
					{#if uniqueCols.length < columns.length}
						<button type="button" class="cf-add" onclick={() => { const unused = columns.find(c => !uniqueCols.includes(c)); if (unused) uniqueCols = [...uniqueCols, unused]; }}>+ Add column</button>
					{/if}
				</div>
			{/if}
		</div>
		<div class="cf-footer">
			{#if onCancel}<Button variant="ghost" onclick={onCancel}>Cancel</Button>{/if}
			<Button variant="primary" loading={previewing} onclick={handlePreview}>Preview SQL →</Button>
		</div>
	{/if}
</div>

<style>
	.constraint-form { display: flex; flex-direction: column; }
	.cf-fields { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
	.cf-type-tabs { display: flex; gap: 0; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 2px; width: fit-content; }
	.cf-tab { padding: 4px 14px; background: none; border: none; border-radius: calc(var(--radius-md) - 2px); cursor: pointer; font-size: 0.75rem; font-weight: 600; font-family: var(--font-mono); color: var(--text-muted); transition: background 80ms, color 80ms; }
	.cf-tab.active { background: var(--surface); color: var(--text-primary); box-shadow: var(--shadow-xs); }
	.cf-field { display: flex; flex-direction: column; gap: 5px; }
	.cf-col-row { display: flex; gap: 6px; align-items: center; margin-bottom: 4px; }
	.cf-col-row .input { flex: 1; font-family: var(--font-mono); }
	.cf-remove { background: none; border: none; font-size: 0.75rem; color: var(--text-muted); cursor: pointer; transition: color 80ms; }
	.cf-remove:hover { color: var(--error); }
	.cf-add { font-size: 0.6875rem; color: var(--brand); background: none; border: none; cursor: pointer; padding: 0; text-align: left; }
	.cf-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
</style>
