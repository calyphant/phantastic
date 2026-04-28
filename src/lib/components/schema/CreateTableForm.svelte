<!-- src/lib/components/schema/CreateTableForm.svelte -->
<script lang="ts">
	import { createTable, addForeignKey, type ColumnDefinition, type SqlPreviewResponse, type FKAction } from '$lib/api/schema';
	import ColumnTypeSelect from './ColumnTypeSelect.svelte';
	import FkEditorPopover from './FkEditorPopover.svelte';
	import SqlPreviewPanel from './SqlPreviewPanel.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { SvelteMap } from 'svelte/reactivity';

	interface FkDraft {
		ref_schema: string;
		ref_table: string;
		ref_column: string;
		on_delete: FKAction;
		on_update: FKAction;
	}

	interface Props {
		connectionId: string;
		schemaName?: string;
		onCreated?: (tableName: string) => void;
		onCancel?: () => void;
	}

	let { connectionId, schemaName = 'public', onCreated, onCancel }: Props = $props();

	let tableName  = $state('');
	let columns    = $state<ColumnDefinition[]>([
		{ name: 'id', data_type: 'bigserial', primary_key: true, nullable: false },
		{ name: 'created_at', data_type: 'timestamptz', nullable: false, default: 'NOW()' },
	]);
	let preview    = $state<SqlPreviewResponse | null>(null);
	let previewing = $state(false);
	let applying   = $state(false);
	let nameError  = $state('');

	// FK definitions per column index
	const fkDrafts = new SvelteMap<number, FkDraft>();

	// FK popover state
	interface FkPopoverState {
		colIndex: number;
		anchorRect: DOMRect;
	}
	let fkPopover = $state<FkPopoverState | null>(null);

	const allTables = $derived(workspace.schema.snapshot?.tables ?? []);

	function addColumn() {
		columns = [...columns, { name: '', data_type: 'text', nullable: true }];
	}

	function removeColumn(i: number) {
		columns = columns.filter((_, idx) => idx !== i);
		// Rebuild FK map with shifted indices
		const fresh = Array.from(fkDrafts.entries());
		fkDrafts.clear();
		for (const [idx, fk] of fresh) {
			if (idx < i) fkDrafts.set(idx, fk);
			else if (idx > i) fkDrafts.set(idx - 1, fk);
		}
	}

	function updateColumn(i: number, patch: Partial<ColumnDefinition>) {
		columns = columns.map((c, idx) => idx === i ? { ...c, ...patch } : c);
	}

	function openFkPopover(e: MouseEvent, colIndex: number) {
		const el = e.currentTarget as HTMLElement;
		fkPopover = {
			colIndex,
			anchorRect: el.getBoundingClientRect(),
		};
	}

	function handleFkSave(fk: FkDraft) {
		if (fkPopover === null) return;
		fkDrafts.set(fkPopover.colIndex, fk);
		fkPopover = null;
	}

	function handleFkRemove() {
		if (fkPopover === null) return;
		fkDrafts.delete(fkPopover.colIndex);
		fkPopover = null;
	}

	// Build SQL preview text that includes FK constraints
	function buildFkSqlSuffix(): string {
		const lines: string[] = [];
		for (const [idx, fk] of fkDrafts) {
			const col = columns[idx];
			if (!col?.name) continue;
			const name = `fk_${tableName.trim()}_${col.name}_${fk.ref_table}`;
			let line = `ALTER TABLE "${schemaName}"."${tableName.trim()}" ADD CONSTRAINT "${name}"`;
			line += ` FOREIGN KEY ("${col.name}") REFERENCES "${fk.ref_schema}"."${fk.ref_table}"("${fk.ref_column}")`;
			if (fk.on_delete !== 'NO ACTION') line += ` ON DELETE ${fk.on_delete}`;
			if (fk.on_update !== 'NO ACTION') line += ` ON UPDATE ${fk.on_update}`;
			line += ';';
			lines.push(line);
		}
		return lines.join('\n');
	}

	async function handlePreview() {
		nameError = '';
		if (!tableName.trim()) { nameError = 'Table name is required'; return; }
		if (columns.some(c => !c.name.trim())) { toasts.warning('All columns need a name'); return; }

		previewing = true;
		try {
			const res = await createTable(connectionId, {
				table_name: tableName.trim(),
				schema_name: schemaName,
				columns,
				dry_run: true,
			});
			// Append FK SQL to the preview
			const fkSql = buildFkSqlSuffix();
			if (fkSql) {
				res.sql = [...res.sql, fkSql];
			}
			preview = res;
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Preview failed');
		} finally {
			previewing = false;
		}
	}

	async function handleApply(confirmToken?: string | null) {
		applying = true;
		try {
			// Step 1: Create the table
			await createTable(connectionId, {
				table_name: tableName.trim(),
				schema_name: schemaName,
				columns,
				dry_run: false,
				confirm_token: confirmToken,
			});

			// Step 2: Add FK constraints
			for (const [idx, fk] of fkDrafts) {
				const col = columns[idx];
				if (!col?.name) continue;
				await addForeignKey(connectionId, {
					table: tableName.trim(),
					name: `fk_${tableName.trim()}_${col.name}_${fk.ref_table}`,
					columns: [col.name],
					ref_table: fk.ref_table,
					ref_columns: [fk.ref_column],
					on_delete: fk.on_delete,
					on_update: fk.on_update,
					schema_name: schemaName,
					dry_run: false,
				});
			}

			toasts.success(`Table "${tableName}" created`);
			onCreated?.(tableName.trim());
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Failed to create table');
		} finally {
			applying = false;
			preview = null;
		}
	}
</script>

<div class="create-table-form">
	{#if preview}
		<div class="ctf-preview">
			<SqlPreviewPanel
				{preview}
				title="Create table SQL"
				{applying}
				onApply={handleApply}
				onCancel={() => (preview = null)}
			/>
		</div>
	{:else}
		<div class="ctf-body">
			<Input
				label="Table name"
				placeholder="e.g. users"
				bind:value={tableName}
				error={nameError}
				class="input-mono"
			/>

			<!-- Columns -->
			<div class="ctf-columns-section">
				<div class="ctf-columns-header">
					<span class="ctf-section-label">Columns</span>
					<button type="button" class="ctf-add-col-btn" onclick={addColumn}>
						+ Add column
					</button>
				</div>

				<!-- Header row -->
				<div class="ctf-col-header-row">
					<span>Name</span>
					<span>Type</span>
					<span>Nullable</span>
					<span>Default</span>
					<span>PK</span>
					<span>FK</span>
					<span></span>
				</div>

				{#each columns as col, i (i)}
					{@const fk = fkDrafts.get(i)}
					<div class="ctf-col-row">
						<input
							type="text"
							class="input input-mono ctf-col-name"
							placeholder="column_name"
							value={col.name}
							oninput={(e) => updateColumn(i, { name: (e.target as HTMLInputElement).value })}
						/>
						<ColumnTypeSelect
							value={col.data_type ?? 'text'}
							onchange={(t) => updateColumn(i, { data_type: t })}
						/>
						<label class="ctf-checkbox" title="Nullable">
							<input
								type="checkbox"
								checked={col.nullable !== false}
								onchange={(e) => updateColumn(i, { nullable: (e.target as HTMLInputElement).checked })}
							/>
						</label>
						<input
							type="text"
							class="input input-mono ctf-col-default"
							placeholder="default…"
							value={col.default ?? ''}
							oninput={(e) => updateColumn(i, { default: (e.target as HTMLInputElement).value || undefined })}
						/>
						<label class="ctf-checkbox" title="Primary key">
							<input
								type="checkbox"
								checked={!!col.primary_key}
								onchange={(e) => updateColumn(i, { primary_key: (e.target as HTMLInputElement).checked })}
							/>
						</label>
						<!-- FK cell -->
						<button
							type="button"
							class="ctf-fk-btn"
							class:has-fk={!!fk}
							onclick={(e) => openFkPopover(e, i)}
							title={fk ? `→ ${fk.ref_table}.${fk.ref_column}` : 'Add foreign key'}
							aria-label={fk ? `FK to ${fk.ref_table}` : 'Add FK'}
						>
							{#if fk}
								<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
									fill="none" stroke="currentColor" stroke-width="2.5"
									stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
									<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
									<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
								</svg>
							{:else}
								<span class="ctf-fk-add">+</span>
							{/if}
						</button>
						<button
							type="button"
							class="ctf-remove-col"
							onclick={() => removeColumn(i)}
							disabled={columns.length <= 1}
							aria-label="Remove column"
						>
							<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="2.5"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
							</svg>
						</button>
					</div>
				{/each}

				{#if fkDrafts.size > 0}
					<div class="ctf-fk-summary">
						<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
							<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
						</svg>
						{fkDrafts.size} foreign key{fkDrafts.size !== 1 ? 's' : ''} configured
					</div>
				{/if}
			</div>
		</div>

		<div class="ctf-footer">
			{#if onCancel}
				<Button variant="ghost" onclick={onCancel}>Cancel</Button>
			{/if}
			<Button variant="primary" loading={previewing} onclick={handlePreview}>
				Preview SQL →
			</Button>
		</div>
	{/if}
</div>

<!-- FK Popover -->
{#if fkPopover}
	{@const existingFk = fkDrafts.get(fkPopover.colIndex) ?? null}
	<FkEditorPopover
		{connectionId}
		{schemaName}
		value={existingFk}
		{allTables}
		anchorRect={fkPopover.anchorRect}
		onsave={handleFkSave}
		onremove={handleFkRemove}
		onclose={() => (fkPopover = null)}
	/>
{/if}

<style>
	.create-table-form { display: flex; flex-direction: column; height: 100%; }

	.ctf-preview { padding: 16px; }

	.ctf-body {
		flex: 1;
		overflow-y: auto;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.ctf-columns-section { display: flex; flex-direction: column; gap: 6px; }

	.ctf-columns-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.ctf-section-label {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-secondary);
		letter-spacing: 0.03em;
	}

	.ctf-add-col-btn {
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--brand);
		background: none;
		border: none;
		cursor: pointer;
		padding: 0;
		transition: opacity 100ms;
	}
	.ctf-add-col-btn:hover { opacity: 0.7; }

	.ctf-col-header-row {
		display: grid;
		grid-template-columns: 1fr 140px 60px 100px 36px 36px 28px;
		gap: 6px;
		padding: 0 4px;
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.ctf-col-row {
		display: grid;
		grid-template-columns: 1fr 140px 60px 100px 36px 36px 28px;
		gap: 6px;
		align-items: center;
	}

	.ctf-col-name, .ctf-col-default { font-size: 0.8125rem; padding: 5px 8px; }

	.ctf-checkbox {
		display: flex;
		justify-content: center;
		cursor: pointer;
	}
	.ctf-checkbox input { accent-color: var(--brand); width: 15px; height: 15px; cursor: pointer; }

	/* FK button in column row */
	.ctf-fk-btn {
		display: flex; align-items: center; justify-content: center;
		width: 28px; height: 28px;
		background: none; border: 1px solid transparent;
		border-radius: var(--radius-sm); cursor: pointer;
		color: var(--text-muted); transition: all 80ms;
	}
	.ctf-fk-btn:hover { border-color: var(--border); background: var(--surface-subtle); }
	.ctf-fk-btn.has-fk {
		color: var(--dv-relation);
		background: color-mix(in srgb, var(--dv-relation) 8%, transparent);
		border-color: color-mix(in srgb, var(--dv-relation) 25%, transparent);
	}
	.ctf-fk-add { font-size: 0.875rem; font-weight: 300; line-height: 1; }

	/* FK summary badge */
	.ctf-fk-summary {
		display: flex; align-items: center; gap: 6px;
		padding: 6px 10px; margin-top: 4px;
		background: color-mix(in srgb, var(--dv-relation) 6%, transparent);
		border: 1px solid color-mix(in srgb, var(--dv-relation) 18%, transparent);
		border-radius: var(--radius-sm);
		font-size: 0.6875rem; font-weight: 500; color: var(--dv-relation);
	}

	.ctf-remove-col {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		background: none;
		border: none;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-sm);
		transition: color 80ms, background 80ms;
	}
	.ctf-remove-col:hover { color: var(--error); background: var(--error-subtle); }
	.ctf-remove-col:disabled { opacity: 0.3; cursor: not-allowed; }

	.ctf-footer {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding: 12px 16px;
		border-top: 1px solid var(--border);
		flex-shrink: 0;
	}

	:global(.input-mono) { font-family: var(--font-mono) !important; }
</style>
