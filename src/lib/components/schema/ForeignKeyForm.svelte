<!-- src/lib/components/schema/ForeignKeyForm.svelte -->
<script lang="ts">
	import { addForeignKey, type FKAction, type SqlPreviewResponse } from '$lib/api/schema';
	import type { TableInfo } from '$lib/api/schema';
	import SqlPreviewPanel from './SqlPreviewPanel.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		tableColumns: string[];
		allTables: TableInfo[];
		schemaName?: string;
		onCreated?: () => void;
		onCancel?: () => void;
	}

	let { connectionId, tableName, tableColumns, allTables, schemaName = 'public', onCreated, onCancel }: Props = $props();

	const FK_ACTIONS: FKAction[] = ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT'];

	let fkName      = $state('');
	let srcCol      = $state('');
	let refTable    = $state('');
	let refCol      = $state('');
	let onDelete    = $state<FKAction>('NO ACTION');
	let onUpdate    = $state<FKAction>('NO ACTION');
	let preview     = $state<SqlPreviewResponse | null>(null);
	let previewing  = $state(false);
	let applying    = $state(false);

	$effect(() => {
		if (!fkName) {
			fkName = `fk_${tableName}_`;
		}
		if (tableColumns.length > 0 && !srcCol) {
			srcCol = tableColumns[0];
		}
		if (allTables.length > 0 && !refTable) {
			refTable = allTables[0].name;
		}
	});

	const refTableInfo = $derived(allTables.find(t => t.name === refTable));
	const refColumns   = $derived(refTableInfo?.columns.map(c => c.name) ?? []);

	$effect(() => {
		if (refColumns.length && !refCol) refCol = refColumns[0];
	});

	async function handlePreview() {
		previewing = true;
		try {
			preview = await addForeignKey(connectionId, {
				table: tableName,
				name: fkName.trim(),
				columns: [srcCol],
				ref_table: refTable,
				ref_columns: [refCol],
				on_delete: onDelete,
				on_update: onUpdate,
				schema_name: schemaName,
				dry_run: true
			});
		} catch (e: unknown) { toasts.error(e instanceof Error ? e.message : 'Preview failed'); }
		finally { previewing = false; }
	}

	async function handleApply() {
		applying = true;
		try {
			await addForeignKey(connectionId, {
				table: tableName, name: fkName.trim(), columns: [srcCol],
				ref_table: refTable, ref_columns: [refCol],
				on_delete: onDelete, on_update: onUpdate,
				schema_name: schemaName, dry_run: false,
			});
			toasts.success('Foreign key added');
			onCreated?.();
		} catch (e: unknown) { toasts.error(e instanceof Error ? e.message : 'Failed'); }
		finally { applying = false; preview = null; }
	}
</script>

<div class="fk-form">
	{#if preview}
		<SqlPreviewPanel {preview} title="Add foreign key SQL" {applying} onApply={handleApply} onCancel={() => (preview = null)} />
	{:else}
		<div class="fk-fields">
			<Input label="Constraint name" bind:value={fkName} class="input-mono" />

			<div class="fk-ref-row">
				<div class="fk-field">
					<label class="label" for="fk-src-col">Column</label>
					<select id="fk-src-col" class="input" bind:value={srcCol}>
						{#each tableColumns as c (c)}<option value={c}>{c}</option>{/each}
					</select>
				</div>
				<span class="fk-arrow" aria-hidden="true">→</span>
				<div class="fk-field">
					<label class="label" for="fk-ref-table">References table</label>
					<select id="fk-ref-table" class="input" bind:value={refTable}>
						{#each allTables as t (t.name)}<option value={t.name}>{t.name}</option>{/each}
					</select>
				</div>
				<div class="fk-field">
					<label class="label" for="fk-ref-col">Column</label>
					<select id="fk-ref-col" class="input" bind:value={refCol}>
						{#each refColumns as c (c)}<option value={c}>{c}</option>{/each}
					</select>
				</div>
			</div>

			<div class="fk-actions-row">
				<div class="fk-field">
					<label class="label" for="fk-on-delete">ON DELETE</label>
					<select id="fk-on-delete" class="input" bind:value={onDelete}>
						{#each FK_ACTIONS as a (a)}<option value={a}>{a}</option>{/each}
					</select>
				</div>
				<div class="fk-field">
					<label class="label" for="fk-on-update">ON UPDATE</label>
					<select id="fk-on-update" class="input" bind:value={onUpdate}>
						{#each FK_ACTIONS as a (a)}<option value={a}>{a}</option>{/each}
					</select>
				</div>
			</div>
		</div>
		<div class="fk-footer">
			{#if onCancel}<Button variant="ghost" onclick={onCancel}>Cancel</Button>{/if}
			<Button variant="primary" loading={previewing} onclick={handlePreview}>Preview SQL →</Button>
		</div>
	{/if}
</div>

<style>
	.fk-form { display: flex; flex-direction: column; }
	.fk-fields { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
	.fk-field { display: flex; flex-direction: column; gap: 5px; flex: 1; min-width: 0; }
	.fk-ref-row { display: flex; align-items: end; gap: 6px; }
	.fk-arrow { padding-bottom: 8px; color: var(--text-muted); flex-shrink: 0; font-size: 1rem; }
	.fk-actions-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
	.fk-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
</style>
