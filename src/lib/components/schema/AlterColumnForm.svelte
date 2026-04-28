<!-- src/lib/components/schema/AlterColumnForm.svelte -->
<script lang="ts">
	import { alterColumn, type ColumnInfo, type SqlPreviewResponse } from '$lib/api/schema';
	import ColumnTypeSelect from './ColumnTypeSelect.svelte';
	import SqlPreviewPanel from './SqlPreviewPanel.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		tableName: string;
		column: ColumnInfo;
		schemaName?: string;
		onAltered?: () => void;
		onCancel?: () => void;
	}

	let { connectionId, tableName, column, schemaName = 'public', onAltered, onCancel }: Props = $props();

	let newName    = $state('');
	let newType    = $state('');
	let nullable   = $state(true);
	let defaultVal = $state('');
	let dropDefault = $state(false);
	let preview    = $state<SqlPreviewResponse | null>(null);
	let previewing = $state(false);
	let applying   = $state(false);

	$effect(() => {
		newName = column.name;
		newType = column.data_type;
		nullable = column.nullable;
		defaultVal = column.default ?? '';
	});

	const hasChanges = $derived(
		newName !== column.name ||
		newType !== column.data_type ||
		nullable !== column.nullable ||
		(dropDefault ? !!column.default : defaultVal !== (column.default ?? ''))
	);

	async function handlePreview() {
		if (!newName.trim()) { toasts.warning('Column name is required'); return; }
		previewing = true;
		try {
			preview = await alterColumn(connectionId, {
				table_name: tableName,
				column_name: column.name,
				schema_name: schemaName,
				new_name:    newName !== column.name ? newName.trim() : undefined,
				new_type:    newType !== column.data_type ? newType : undefined,
				set_nullable: nullable !== column.nullable ? nullable : undefined,
				set_default:  (!dropDefault && defaultVal.trim() && defaultVal !== column.default) ? defaultVal.trim() : undefined,
				drop_default: dropDefault,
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
			await alterColumn(connectionId, {
				table_name: tableName,
				column_name: column.name,
				schema_name: schemaName,
				new_name:    newName !== column.name ? newName.trim() : undefined,
				new_type:    newType !== column.data_type ? newType : undefined,
				set_nullable: nullable !== column.nullable ? nullable : undefined,
				set_default:  (!dropDefault && defaultVal.trim() && defaultVal !== column.default) ? defaultVal.trim() : undefined,
				drop_default: dropDefault,
				dry_run: false,
			});
			toasts.success(`Column "${column.name}" altered`);
			onAltered?.();
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Failed to alter column');
		} finally {
			applying = false;
			preview = null;
		}
	}
</script>

<div class="alter-form">
	{#if preview}
		<SqlPreviewPanel
			{preview}
			title="Alter column SQL"
			{applying}
			onApply={handleApply}
			onCancel={() => (preview = null)}
		/>
	{:else}
		<div class="alter-form-fields">
			<div class="alter-original">
				<span class="alter-orig-label">Editing column</span>
				<code class="alter-orig-name">{column.name}</code>
				<code class="alter-orig-type">{column.data_type}</code>
			</div>

			<Input label="New name" bind:value={newName} class="input-mono" />

			<div class="alter-field">
				<label class="label" for="alter-type">Type</label>
				<ColumnTypeSelect id="alter-type" bind:value={newType} />
				{#if newType !== column.data_type}
					<p class="alter-type-warn">
						⚠ Changing type may cause data loss if existing values can't be cast.
					</p>
				{/if}
			</div>

			<div class="alter-row">
				<label class="alter-check">
					<input type="checkbox" bind:checked={nullable} />
					<span>Nullable</span>
				</label>
			</div>

			<div class="alter-default-section">
				<Input
					label="Default value"
					placeholder="e.g. NOW(), 0"
					bind:value={defaultVal}
					disabled={dropDefault}
					class="input-mono"
				/>
				{#if column.default}
					<label class="alter-check alter-drop-default">
						<input type="checkbox" bind:checked={dropDefault} />
						<span>Drop default</span>
					</label>
				{/if}
			</div>
		</div>

		<div class="alter-form-footer">
			{#if onCancel}
				<Button variant="ghost" onclick={onCancel}>Cancel</Button>
			{/if}
			<Button variant="primary" loading={previewing} disabled={!hasChanges} onclick={handlePreview}>
				Preview SQL →
			</Button>
		</div>
	{/if}
</div>

<style>
	.alter-form { display: flex; flex-direction: column; }
	.alter-form-fields { display: flex; flex-direction: column; gap: 12px; padding: 16px; }

	.alter-original {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
	}

	.alter-orig-label {
		font-size: 0.6875rem;
		color: var(--text-muted);
		flex-shrink: 0;
	}

	.alter-orig-name {
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-primary);
		background: none;
		border: none;
		padding: 0;
	}

	.alter-orig-type {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-muted);
		background: none;
		border: none;
		padding: 0;
	}

	.alter-field { display: flex; flex-direction: column; gap: 5px; }

	.alter-type-warn {
		font-size: 0.6875rem;
		color: var(--warning);
		margin: 2px 0 0;
	}

	.alter-row { display: flex; gap: 16px; }

	.alter-check {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.8125rem;
		color: var(--text-secondary);
		cursor: pointer;
	}
	.alter-check input { accent-color: var(--brand); }

	.alter-default-section { display: flex; flex-direction: column; gap: 6px; }
	.alter-drop-default { color: var(--error); }
	.alter-drop-default input { accent-color: var(--error); }

	.alter-form-footer {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding: 12px 16px;
		border-top: 1px solid var(--border);
	}
</style>
