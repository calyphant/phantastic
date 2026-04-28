<!-- src/lib/components/schema/AddColumnForm.svelte -->
<script lang="ts">
	import { addColumn, type SqlPreviewResponse } from '$lib/api/schema';
	import ColumnTypeSelect from './ColumnTypeSelect.svelte';
	import SqlPreviewPanel from './SqlPreviewPanel.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		schemaName?: string;
		onAdded?: () => void;
		onCancel?: () => void;
	}

	let { connectionId, tableName, schemaName = 'public', onAdded, onCancel }: Props = $props();

	let colName    = $state('');
	let dataType   = $state('text');
	let nullable   = $state(true);
	let defaultVal = $state('');
	let preview    = $state<SqlPreviewResponse | null>(null);
	let previewing = $state(false);
	let applying   = $state(false);

	async function handlePreview() {
		if (!colName.trim()) { toasts.warning('Column name is required'); return; }
		previewing = true;
		try {
			preview = await addColumn(connectionId, {
				table_name: tableName,
				schema_name: schemaName,
				column: {
					name: colName.trim(),
					data_type: dataType,
					nullable,
					default: defaultVal.trim() || undefined,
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
			await addColumn(connectionId, {
				table_name: tableName,
				schema_name: schemaName,
				column: {
					name: colName.trim(),
					data_type: dataType,
					nullable,
					default: defaultVal.trim() || undefined,
				},
				dry_run: false,
			});
			toasts.success(`Column "${colName}" added`);
			onAdded?.();
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Failed to add column');
		} finally {
			applying = false;
			preview = null;
		}
	}
</script>

<div class="col-form">
	{#if preview}
		<SqlPreviewPanel
			{preview}
			title="Add column SQL"
			{applying}
			onApply={handleApply}
			onCancel={() => (preview = null)}
		/>
	{:else}
		<div class="col-form-fields">
			<Input label="Column name" placeholder="e.g. email" bind:value={colName} class="input-mono" />

			<div class="col-form-field">
				<label class="label" for="col-type">Type</label>
				<ColumnTypeSelect id="col-type" bind:value={dataType} />
			</div>

			<div class="col-form-row">
				<Input
					label="Default value"
					placeholder="e.g. NOW(), 0, ''"
					bind:value={defaultVal}
					class="input-mono"
				/>
				<label class="col-nullable-check">
					<input type="checkbox" bind:checked={nullable} />
					<span>Nullable</span>
				</label>
			</div>
		</div>

		<div class="col-form-footer">
			{#if onCancel}
				<Button variant="ghost" onclick={onCancel}>Cancel</Button>
			{/if}
			<Button variant="primary" loading={previewing} onclick={handlePreview}>
				Preview SQL →
			</Button>
		</div>
	{/if}
</div>

<style>
	.col-form { display: flex; flex-direction: column; gap: 0; }
	.col-form-fields { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
	.col-form-field { display: flex; flex-direction: column; gap: 5px; }
	.col-form-row { display: grid; grid-template-columns: 1fr auto; gap: 12px; align-items: end; }

	.col-nullable-check {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.8125rem;
		color: var(--text-secondary);
		cursor: pointer;
		padding-bottom: 8px;
		white-space: nowrap;
	}
	.col-nullable-check input { accent-color: var(--brand); }

	.col-form-footer {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding: 12px 16px;
		border-top: 1px solid var(--border);
	}
</style>
