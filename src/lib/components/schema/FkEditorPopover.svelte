<!-- src/lib/components/schema/FkEditorPopover.svelte -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { getSchemaSnapshot, type TableInfo, type FKAction } from '$lib/api/schema';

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
		/** Current FK draft value (null if adding new) */
		value: FkDraft | null;
		/** All tables from the workspace (avoids re-fetch if available) */
		allTables?: TableInfo[];
		anchorRect: DOMRect;
		onsave: (fk: FkDraft) => void;
		onremove: () => void;
		onclose: () => void;
	}

	let {
		connectionId,
		schemaName = 'public',
		value,
		allTables = [],
		anchorRect,
		onsave,
		onremove,
		onclose,
	}: Props = $props();

	const __initVal = untrack(() => value);
	const __initSchema = untrack(() => schemaName);
	const __initAllTables = untrack(() => allTables);

	const FK_ACTIONS: FKAction[] = ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT'];

	// Draft state
	let refSchema  = $state(__initVal?.ref_schema ?? __initSchema);
	let refTable   = $state(__initVal?.ref_table ?? '');
	let refColumn  = $state(__initVal?.ref_column ?? '');
	let onDelete   = $state<FKAction>(__initVal?.on_delete ?? 'NO ACTION');
	let onUpdate   = $state<FKAction>(__initVal?.on_update ?? 'NO ACTION');

	// Schema list
	let schemas       = $state<string[]>([__initSchema]);
	let tables        = $state<TableInfo[]>(__initAllTables);
	let loadingSchema = $state(false);

	// Compute available tables for selected schema
	const tablesInSchema = $derived(
		tables.filter(t => t.schema === refSchema)
	);

	// Columns of selected ref table
	const selectedTable = $derived(tables.find(t => t.name === refTable && t.schema === refSchema));
	const refColumns    = $derived(selectedTable?.columns.map(c => c.name) ?? []);

	// Position
	let popoverEl = $state<HTMLDivElement | null>(null);
	let posStyle  = $state('');

	$effect(() => {
		if (!popoverEl || !anchorRect) return;
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const pw = 320;
		const ph = popoverEl.offsetHeight || 360;

		let top  = anchorRect.bottom + 6;
		let left = anchorRect.left;

		if (top + ph > vh - 16) top = anchorRect.top - ph - 6;
		if (left + pw > vw - 16) left = vw - pw - 16;
		if (left < 16) left = 16;

		posStyle = `top:${top}px;left:${left}px;width:${pw}px;`;
	});

	// Auto-select first table/column when they change
	$effect(() => {
		if (tablesInSchema.length > 0 && !tablesInSchema.find(t => t.name === refTable)) {
			refTable = tablesInSchema[0].name;
		}
	});

	$effect(() => {
		if (refColumns.length > 0 && !refColumns.includes(refColumn)) {
			refColumn = refColumns[0];
		}
	});

	function handleSave() {
		if (!refTable || !refColumn) return;
		onsave({
			ref_schema: refSchema,
			ref_table: refTable,
			ref_column: refColumn,
			on_delete: onDelete,
			on_update: onUpdate,
		});
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') onclose();
	}

	onMount(async () => {
		if (tables.length === 0) {
			loadingSchema = true;
			try {
				const snap = await getSchemaSnapshot(connectionId, schemaName);
				schemas = snap.schemas;
				tables  = snap.tables;
			} catch { /* use empty */ }
			finally { loadingSchema = false; }
		} else {
			// Derive schemas from allTables
			schemas = [...new Set(tables.map(t => t.schema))];
		}
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="fkep-backdrop" onclick={onclose}></div>

<div class="fkep-popover" bind:this={popoverEl} style={posStyle} role="dialog" aria-label="Foreign Key Editor">
	<div class="fkep-header">
		<span class="fkep-title">
			{#if value}Edit Foreign Key{:else}Add Foreign Key{/if}
		</span>
		<button class="fkep-close" onclick={onclose} aria-label="Close">
			<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
			</svg>
		</button>
	</div>

	<div class="fkep-body">
		{#if loadingSchema}
			<div class="fkep-loading">Loading schemas…</div>
		{:else}
			<!-- Schema -->
			<div class="fkep-field">
				<label class="fkep-label" for="fkep-schema">Schema</label>
				<select id="fkep-schema" class="fkep-select" bind:value={refSchema}>
					{#each schemas as s (s)}<option value={s}>{s}</option>{/each}
				</select>
			</div>

			<!-- Table -->
			<div class="fkep-field">
				<label class="fkep-label" for="fkep-table">References table</label>
				<select id="fkep-table" class="fkep-select" bind:value={refTable}>
					{#each tablesInSchema as t (t.name)}<option value={t.name}>{t.name}</option>{/each}
				</select>
			</div>

			<!-- Column -->
			<div class="fkep-field">
				<label class="fkep-label" for="fkep-col">References column</label>
				<select id="fkep-col" class="fkep-select" bind:value={refColumn}>
					{#each refColumns as c (c)}<option value={c}>{c}</option>{/each}
				</select>
			</div>

			<!-- ON DELETE / ON UPDATE -->
			<div class="fkep-actions-row">
				<div class="fkep-field">
					<label class="fkep-label" for="fkep-ondelete">ON DELETE</label>
					<select id="fkep-ondelete" class="fkep-select fkep-select-sm" bind:value={onDelete}>
						{#each FK_ACTIONS as a (a)}<option value={a}>{a}</option>{/each}
					</select>
				</div>
				<div class="fkep-field">
					<label class="fkep-label" for="fkep-onupdate">ON UPDATE</label>
					<select id="fkep-onupdate" class="fkep-select fkep-select-sm" bind:value={onUpdate}>
						{#each FK_ACTIONS as a (a)}<option value={a}>{a}</option>{/each}
					</select>
				</div>
			</div>
		{/if}
	</div>

	<div class="fkep-footer">
		{#if value}
			<button class="fkep-remove-btn" onclick={onremove}>Remove FK</button>
		{/if}
		<div class="fkep-footer-right">
			<button class="fkep-cancel-btn" onclick={onclose}>Cancel</button>
			<button class="fkep-save-btn" onclick={handleSave} disabled={!refTable || !refColumn}>Save</button>
		</div>
	</div>
</div>

<style>
	.fkep-backdrop {
		position: fixed; inset: 0; z-index: calc(var(--z-dropdown) - 1);
		background: transparent;
	}

	.fkep-popover {
		position: fixed;
		z-index: var(--z-dropdown);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-xl);
		overflow: hidden;
		display: flex;
		flex-direction: column;
		animation: scale-in 130ms var(--ease-out);
	}

	.fkep-header {
		display: flex; align-items: center; justify-content: space-between;
		padding: 10px 14px;
		background: var(--surface-subtle);
		border-bottom: 1px solid var(--border);
	}

	.fkep-title { font-size: 0.8125rem; font-weight: 600; color: var(--text-primary); }

	.fkep-close {
		display: flex; align-items: center; justify-content: center;
		width: 24px; height: 24px; background: none; border: none;
		cursor: pointer; color: var(--text-muted); border-radius: var(--radius-sm);
		transition: color 80ms, background 80ms;
	}
	.fkep-close:hover { color: var(--text-primary); background: var(--surface); }

	.fkep-body {
		padding: 12px 14px;
		display: flex; flex-direction: column; gap: 10px;
	}

	.fkep-loading { font-size: 0.75rem; color: var(--text-muted); text-align: center; padding: 20px; }

	.fkep-field { display: flex; flex-direction: column; gap: 4px; }

	.fkep-label {
		font-size: 0.6875rem; font-weight: 600; color: var(--text-muted);
		letter-spacing: 0.03em; text-transform: uppercase;
	}

	.fkep-select {
		width: 100%; height: 30px; padding: 0 8px;
		font-size: 0.8125rem; font-family: var(--font-mono);
		background: var(--surface-subtle); border: 1px solid var(--border);
		border-radius: var(--radius-md); color: var(--text-primary);
		outline: none; cursor: pointer; transition: border-color 100ms;
	}
	.fkep-select:focus { border-color: var(--brand); }
	.fkep-select-sm { font-size: 0.75rem; height: 28px; }

	.fkep-actions-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

	.fkep-footer {
		display: flex; align-items: center; justify-content: space-between;
		padding: 10px 14px;
		border-top: 1px solid var(--border);
		gap: 8px;
	}

	.fkep-footer-right { display: flex; gap: 6px; margin-left: auto; }

	.fkep-remove-btn {
		font-size: 0.75rem; font-weight: 500; color: var(--error);
		background: none; border: none; cursor: pointer; padding: 4px 8px;
		border-radius: var(--radius-sm); transition: background 80ms;
	}
	.fkep-remove-btn:hover { background: var(--error-subtle); }

	.fkep-cancel-btn {
		font-size: 0.75rem; font-weight: 500; color: var(--text-secondary);
		background: none; border: 1px solid var(--border); cursor: pointer;
		padding: 5px 12px; border-radius: var(--radius-md); transition: background 80ms;
	}
	.fkep-cancel-btn:hover { background: var(--surface-subtle); }

	.fkep-save-btn {
		font-size: 0.75rem; font-weight: 600; color: white;
		background: var(--brand); border: 1px solid var(--brand); cursor: pointer;
		padding: 5px 14px; border-radius: var(--radius-md); transition: background 80ms;
	}
	.fkep-save-btn:hover:not(:disabled) { background: var(--brand-hover); }
	.fkep-save-btn:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
