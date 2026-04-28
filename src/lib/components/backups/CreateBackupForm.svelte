<!-- src/lib/components/backups/CreateBackupForm.svelte -->
<script lang="ts">
	import { createBackup, type Backup } from '$lib/api/backups';
	import { toasts } from '$lib/stores/toasts.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';

	interface Props {
		connectionId: string;
		onCreated: (backup: Backup) => void;
		onCancel?: () => void;
	}

	let { connectionId, onCreated, onCancel }: Props = $props();

	let label      = $state(`backup_${new Date().toISOString().slice(0, 10)}`);
	let format     = $state<'calyph' | 'sql'>('calyph');
	let schemaOnly = $state(false);
	let creating   = $state(false);

	async function handleCreate() {
		if (!label.trim()) { toasts.warning('Label is required'); return; }
		creating = true;
		try {
			const res = await createBackup(connectionId, {
				label: label.trim(),
				format,
				schema_only: schemaOnly,
			});
			toasts.success('Backup started', { description: 'It will appear in the list when complete.' });
			// Map CreatedBackupResponse → partial Backup shape for list
			onCreated({
				id: res.id,
				label: label.trim(),
				format,
				status: res.status,
				size_bytes: res.size_bytes,
				part_count: res.part_count,
				total_rows: null,
				schema_version: res.schema_version,
				schema_order_index: res.schema_order_index,
				error: null,
				created_at: new Date().toISOString(),
				completed_at: null,
			});
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Failed to create backup');
		} finally {
			creating = false;
		}
	}
</script>

<div class="cbf">
	<div class="cbf-fields">
		<Input label="Backup label" bind:value={label} class="input-mono" />

		<div class="cbf-field">
			<span class="label">Format</span>
			<div class="cbf-format-options">
				{#each ([
					['calyph', '.calyph', 'Calyphant native format — supports row data, diffs, and restore'],
					['sql',    '.sql',    'Plain SQL dump — compatible with pg_restore'],
				] as const) as [val, ext, desc] (val)}
					<label class="cbf-format-option" class:active={format === val}>
						<input type="radio" bind:group={format} value={val} class="sr-only" />
						<span class="cbf-format-ext">{ext}</span>
						<span class="cbf-format-desc">{desc}</span>
					</label>
				{/each}
			</div>
		</div>

		<label class="cbf-schema-only">
			<input type="checkbox" bind:checked={schemaOnly} />
			<div>
				<span class="cbf-schema-label">Schema only</span>
				<span class="cbf-schema-hint">Captures DDL structure without row data. Much faster for large databases.</span>
			</div>
		</label>
	</div>

	<div class="cbf-footer">
		{#if onCancel}
			<Button variant="ghost" onclick={onCancel}>Cancel</Button>
		{/if}
		<Button variant="primary" loading={creating} onclick={handleCreate}>
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0-3.33-3.33a2 2 0 0 0-2.83 0L12 15"/>
				<path d="m2 16 3.33-3.33a2 2 0 0 1 2.83 0L10 14"/>
			</svg>
			{creating ? 'Creating…' : 'Create backup'}
		</Button>
	</div>
</div>

<style>
	.cbf { display: flex; flex-direction: column; }
	.cbf-fields { display: flex; flex-direction: column; gap: 14px; padding: 16px; }
	.cbf-field { display: flex; flex-direction: column; gap: 6px; }

	.cbf-format-options { display: flex; flex-direction: column; gap: 6px; }

	.cbf-format-option {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 10px 12px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		transition: border-color 100ms, background 100ms;
	}
	.cbf-format-option.active { border-color: var(--brand); background: var(--brand-subtle); }

	.cbf-format-ext { font-family: var(--font-mono); font-size: 0.8125rem; font-weight: 600; color: var(--text-primary); }
	.cbf-format-desc { font-size: 0.6875rem; color: var(--text-muted); line-height: 1.3; }

	.cbf-schema-only {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 10px 12px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
	}
	.cbf-schema-only input { accent-color: var(--brand); margin-top: 2px; cursor: pointer; }
	.cbf-schema-label { font-size: 0.8125rem; font-weight: 500; color: var(--text-primary); display: block; }
	.cbf-schema-hint { font-size: 0.6875rem; color: var(--text-muted); display: block; line-height: 1.4; margin-top: 2px; }

	.cbf-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
</style>
