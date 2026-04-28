<!-- src/lib/components/table-editor/TableGrid.svelte -->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { createVirtualizer } from '@tanstack/svelte-virtual';
	import {
		updateRow,
		deleteRow,
		claimRowLock,
		releaseRowLock,
		renewRowLock,
		type ActiveLock,
	} from '$lib/api/tables';
	import type { ForeignKey } from '$lib/api/schema';
	import { formatCellValue } from '$lib/utils/format';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { auth } from '$lib/stores/auth.svelte';
	import LockIndicator from './LockIndicator.svelte';
	import FkPopover    from './FkPopover.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';

	interface Props {
		rows: Record<string, unknown>[];
		columns: string[];
		pkColumn: string;
		connectionId: string;
		tableName: string;
		schemaName?: string;
		totalRows: number;
		loading?: boolean;
		activeLocks?: ActiveLock[];
		foreignKeys?: ForeignKey[];
		/** Tables that will cascade-delete when a row here is deleted */
		inboundCascades?: { table: string; fk: ForeignKey }[];
		selectedRowKeys: Set<unknown>;
		onselectionchange: (keys: Set<unknown>) => void;
		onrowupdated: () => void;
		onrowdeleted: () => void;
		onghostsubmit?: (data: Record<string, unknown>) => Promise<void>;
		onghostcancel?: () => void;
	}

	let {
		rows,
		columns,
		pkColumn,
		connectionId,
		tableName,
		schemaName = 'public',
		totalRows,
		loading = false,
		activeLocks = [],
		foreignKeys = [],
		inboundCascades = [],
		selectedRowKeys,
		onselectionchange,
		onrowupdated,
		onrowdeleted,
		onghostsubmit,
		onghostcancel,
	}: Props = $props();

	// ── Constants ────────────────────────────────────────────────────
	const VIRTUAL_THRESHOLD = 500;
	const ROW_H_COMPACT      = 28;
	const ROW_H_DEFAULT      = 33;
	const COL_MIN_W          = 60;
	const COL_MAX_W          = 600;
	const COL_DEFAULT_W      = 160;
	const NUM_COL_W          = 48;
	const CHECK_COL_W        = 36;
	const ACTION_COL_W       = 36;

	// ── Display options ──────────────────────────────────────────────
	let wrapText = $state(false);
	let compact  = $state(false);

	const rowHeight = $derived(compact ? ROW_H_COMPACT : ROW_H_DEFAULT);

	// ── FK lookup ────────────────────────────────────────────────────
	const fkByColumn = $derived.by(() => {
		const map = new SvelteMap<string, ForeignKey>();
		for (const fk of foreignKeys) {
			for (const col of fk.columns) map.set(col, fk);
		}
		return map;
	});

	// ── FK popover ───────────────────────────────────────────────────
	interface FkPopoverState {
		fk: ForeignKey;
		fkColumn: string;
		fkValue: unknown;
		anchorRect: DOMRect;
	}
	let fkPopover = $state<FkPopoverState | null>(null);

	function openFkPopover(e: MouseEvent, col: string, value: unknown) {
		const fk = fkByColumn.get(col);
		if (!fk || value == null) return;
		e.stopPropagation();
		fkPopover = {
			fk,
			fkColumn: col,
			fkValue: value,
			anchorRect: (e.currentTarget as HTMLElement).getBoundingClientRect(),
		};
	}

	// ── Column widths ────────────────────────────────────────────────
	let colWidths = $state<Record<string, number>>({});

	function getColWidth(col: string): number {
		return colWidths[col] ?? COL_DEFAULT_W;
	}

	const totalTableWidth = $derived(
		CHECK_COL_W + NUM_COL_W + ACTION_COL_W +
		columns.reduce((sum, col) => sum + getColWidth(col), 0)
	);

	$effect(() => {
		if (columns.length > 0 && rows.length > 0) fitAllColumns();
	});

	function fitColumn(col: string) {
		const headerLen  = col.length;
		const maxContent = rows.slice(0, 80).reduce((max, row) => {
			return Math.max(max, formatCellValue(row[col]).text.length);
		}, 0);
		colWidths = { ...colWidths, [col]: Math.max(COL_MIN_W, Math.min(COL_MAX_W, Math.max(headerLen, maxContent) * 7.5 + 24)) };
	}

	function fitAllColumns() {
		const next: Record<string, number> = {};
		for (const col of columns) {
			const headerLen  = col.length;
			const maxContent = rows.slice(0, 80).reduce((max, row) => {
				return Math.max(max, formatCellValue(row[col]).text.length);
			}, 0);
			next[col] = Math.max(COL_MIN_W, Math.min(COL_MAX_W, Math.max(headerLen, maxContent) * 7.5 + 24));
		}
		colWidths = next;
	}

	// ── Column resize ────────────────────────────────────────────────
	let resizingCol  = $state<string | null>(null);
	let resizeStartX = 0;
	let resizeStartW = 0;

	function startResize(e: MouseEvent, col: string) {
		e.preventDefault();
		resizingCol  = col;
		resizeStartX = e.clientX;
		resizeStartW = getColWidth(col);
		function onMove(ev: MouseEvent) {
			if (!resizingCol) return;
			colWidths = { ...colWidths, [resizingCol]: Math.max(COL_MIN_W, Math.min(COL_MAX_W, resizeStartW + (ev.clientX - resizeStartX))) };
		}
		function onUp() {
			resizingCol = null;
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('mouseup', onUp);
		}
		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);
	}

	// ── Editing ──────────────────────────────────────────────────────
	let editingCell  = $state<{ rowIdx: number; col: string } | null>(null);
	let editingValue = $state('');
	let savingCell   = $state(false);

	// ── Delete (single row) ──────────────────────────────────────────
	let deleteConfirmRow = $state<Record<string, unknown> | null>(null);
	let deletingRow      = $state(false);
	/** Cascade toggle state — per-open dialog */
	let deleteWithCascade = $state(false);

	// ── Scroll container ─────────────────────────────────────────────
	let scrollEl = $state<HTMLDivElement | null>(null);

	// ── Selection ────────────────────────────────────────────────────
	function toggleRow(pk: unknown) {
		const next = new SvelteSet(selectedRowKeys);
		if (next.has(pk)) next.delete(pk); else next.add(pk);
		onselectionchange(next);
	}

	function toggleAll() {
		if (selectedRowKeys.size === rows.length) {
			onselectionchange(new SvelteSet());
		} else {
			onselectionchange(new SvelteSet(rows.map(r => r[pkColumn])));
		}
	}

	const allSelected  = $derived(rows.length > 0 && selectedRowKeys.size === rows.length);

	// ── Locks ────────────────────────────────────────────────────────
	function lockForRow(pk: unknown): ActiveLock | undefined {
		return activeLocks.find(l => String(l.pk_value) === String(pk));
	}

	let lockRenewInterval: ReturnType<typeof setInterval> | null = null;
	let currentLockPk: unknown = null;

	async function startEdit(rowIdx: number, col: string) {
		if (fkByColumn.has(col)) return; // FK cells open popover, not editor

		const row = rows[rowIdx];
		const isGhost = row.__isGhost === true;

		if (!isGhost) {
			const pk  = row[pkColumn];
			if (pk == null) return;

			try {
				const lock = await claimRowLock(connectionId, tableName, String(pk), schemaName);
				if (lock.conflict && lock.holder.user_id !== auth.user?.id) {
					toasts.warning(`Row is being edited by ${lock.holder.user_email}`);
					return;
				}
			} catch { /* continue without lock */ }

			currentLockPk = pk;
			lockRenewInterval = setInterval(() => {
				renewRowLock(connectionId, tableName, String(pk), schemaName).catch(() => {});
			}, 15_000);
		}

		editingCell  = { rowIdx, col };
		const val    = row[col];
		editingValue = val == null ? '' : typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val);
	}

	async function commitEdit() {
		if (!editingCell) return;
		const row = rows[editingCell.rowIdx];
		const isGhost = row.__isGhost === true;

		savingCell = true;
		try {
			const val = editingValue === '' ? null : editingValue;
			if (isGhost) {
				row[editingCell.col] = val;
			} else {
				const pk  = row[pkColumn];
				if (pk == null) throw new Error("Missing PK");
				await updateRow(connectionId, tableName, String(pk), {
					data: { [editingCell.col]: val },
					row_version: row,
				}, { schema_name: schemaName, pk_column: pkColumn });
				toasts.success('Row updated');
				onrowupdated();
			}
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : 'Unknown error';
			toasts.error('Update failed', { description: msg });
		} finally {
			savingCell = false;
			cancelEdit();
		}
	}

	async function cancelEdit() {
		if (currentLockPk != null) {
			releaseRowLock(connectionId, tableName, String(currentLockPk), schemaName).catch(() => {});
			currentLockPk = null;
		}
		if (lockRenewInterval) { clearInterval(lockRenewInterval); lockRenewInterval = null; }
		editingCell  = null;
		editingValue = '';
	}

	function handleCellKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitEdit(); }
		if (e.key === 'Escape')               { cancelEdit(); }
		if (e.key === 'Tab')                  { e.preventDefault(); commitEdit(); }
	}

	// Open delete dialog — reset cascade toggle each time
	function openDeleteDialog(row: Record<string, unknown>) {
		deleteWithCascade = false;
		deleteConfirmRow  = row;
	}

	async function confirmDeleteRow() {
		if (!deleteConfirmRow) return;
		const pk = deleteConfirmRow[pkColumn];
		if (pk == null) return;
		deletingRow = true;
		try {
			await deleteRow(connectionId, tableName, String(pk), false, {
				schema_name: schemaName,
				pk_column: pkColumn,
				cascade: deleteWithCascade,
			});
			await deleteRow(connectionId, tableName, String(pk), true, {
				schema_name: schemaName,
				pk_column: pkColumn,
				cascade: deleteWithCascade,
			});
			toasts.success('Row deleted');
			onrowdeleted();
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : 'Unknown error';
			toasts.error('Delete failed', { description: msg });
		} finally {
			deletingRow      = false;
			deleteConfirmRow = null;
		}
	}

	// ── Virtualizer ──────────────────────────────────────────────────
	const useVirtual = $derived(rows.length >= VIRTUAL_THRESHOLD);

	// Typed explicitly as HTMLDivElement to satisfy @tanstack/svelte-virtual
	let virtualizerStore = $derived.by(() => {
		if (useVirtual && scrollEl) {
			return createVirtualizer({
				count: rows.length,
				getScrollElement: () => scrollEl!,
				estimateSize: () => rowHeight,
				overscan: 10,
			});
		}
		return null;
	});

	const virtualItems  = $derived($virtualizerStore?.getVirtualItems() ?? []);
	const totalVirtualH = $derived($virtualizerStore?.getTotalSize() ?? rows.length * rowHeight);

	// Log totalRows to avoid unused warning
	$effect(() => {
		if (totalRows < 0) console.log('Total rows:', totalRows);
	});

	onDestroy(() => {
		if (lockRenewInterval) clearInterval(lockRenewInterval);
		if (currentLockPk != null) {
			releaseRowLock(connectionId, tableName, String(currentLockPk), schemaName).catch(() => {});
		}
	});
</script>

<!-- ── Controls ─────────────────────────────────────────────────── -->
<div class="grid-controls" role="toolbar" aria-label="Grid display options">
	<button class="ctrl-btn" class:active={wrapText}
		onclick={() => (wrapText = !wrapText)} title="Toggle text wrap" aria-pressed={wrapText}>
		<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
			fill="none" stroke="currentColor" stroke-width="2"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<polyline points="17 1 21 5 17 9"/>
			<path d="M3 11V9a4 4 0 0 1 4-4h14"/>
			<polyline points="7 23 3 19 7 15"/>
			<path d="M21 13v2a4 4 0 0 1-4 4H3"/>
		</svg>
		Wrap
	</button>

	<button class="ctrl-btn" class:active={compact}
		onclick={() => (compact = !compact)} title="Compact rows" aria-pressed={compact}>
		<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
			fill="none" stroke="currentColor" stroke-width="2"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<line x1="3" y1="5"  x2="21" y2="5"/>
			<line x1="3" y1="9"  x2="21" y2="9"/>
			<line x1="3" y1="13" x2="21" y2="13"/>
			<line x1="3" y1="17" x2="21" y2="17"/>
		</svg>
		Compact
	</button>

	<div class="ctrl-sep"></div>

	<button class="ctrl-btn" onclick={fitAllColumns} title="Fit all columns to content">
		<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
			fill="none" stroke="currentColor" stroke-width="2"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<polyline points="15 3 21 3 21 9"/>
			<polyline points="9 21 3 21 3 15"/>
			<line x1="21" y1="3"  x2="14" y2="10"/>
			<line x1="3"  y1="21" x2="10" y2="14"/>
		</svg>
		Fit columns
	</button>

	{#if foreignKeys.length > 0}
		<div class="ctrl-sep"></div>
		<span class="ctrl-fk-badge" title="{foreignKeys.length} foreign key{foreignKeys.length > 1 ? 's' : ''} — click teal cells to preview">
			<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
				<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
			</svg>
			{foreignKeys.length} FK{foreignKeys.length > 1 ? 's' : ''}
		</span>
	{/if}

	{#if resizingCol}
		<span class="resize-hint">{Math.round(getColWidth(resizingCol))}px</span>
	{/if}
</div>

<!-- ── Grid ─────────────────────────────────────────────────────── -->
<div class="grid-wrap" class:wrap-text={wrapText} class:compact-rows={compact} bind:this={scrollEl}>
	{#if loading && rows.length === 0}
		<div class="grid-loading">
			<div class="grid-loading-header">
				{#each columns as col (col)}<div class="gl-header-cell"></div>{/each}
			</div>
			{#each Array(14) as _, i (i)}
				<div class="grid-loading-row">
					{#each columns as col (col)}<div class="gl-cell"><div class="gl-shimmer"></div></div>{/each}
				</div>
			{/each}
		</div>

	{:else if rows.length === 0}
		<div class="grid-empty">
			<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="1.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M3 3h18v18H3z"/>
				<path d="M3 9h18M3 15h18M9 3v18"/>
			</svg>
			<span>No rows found</span>
			<p>Try adjusting your filters or add a new row</p>
		</div>

	{:else}
		<table class="grid-table" role="grid" aria-label="{tableName} data" style="width:{totalTableWidth}px;">
			<colgroup>
				<col style="width:{CHECK_COL_W}px;" />
				<col style="width:{NUM_COL_W}px;" />
				{#each columns as col (col)}<col style="width:{getColWidth(col)}px;" />{/each}
				<col style="width:{ACTION_COL_W}px;" />
			</colgroup>

			<thead class="grid-thead">
				<tr>
					<th class="grid-th th-check" scope="col">
						<input type="checkbox" class="grid-checkbox"
							checked={allSelected}
							onchange={toggleAll} aria-label="Select all rows" />
					</th>
					<th class="grid-th th-num" scope="col">#</th>

					{#each columns as col (col)}
						{@const isFkCol = fkByColumn.has(col)}
						<th class="grid-th" class:fk-col-header={isFkCol} scope="col">
							<div class="th-inner">
								{#if col === pkColumn}<span class="pk-icon" title="Primary key">🔑</span>{/if}
								{#if isFkCol}
									<span class="fk-th-icon" title="Foreign key column">
										<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9" viewBox="0 0 24 24"
											fill="none" stroke="currentColor" stroke-width="2.5"
											stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
											<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
											<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
										</svg>
									</span>
								{/if}
								<span class="th-label" title={col}>{col}</span>
								<button class="th-fit-btn" tabindex="-1"
									onclick={() => fitColumn(col)} title="Auto-fit" aria-label="Fit {col} column">⇔</button>
							</div>
							<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
							<div class="resize-handle" class:is-resizing={resizingCol === col}
								onmousedown={(e) => startResize(e, col)}
								role="separator" aria-label="Resize {col}" tabindex="-1"></div>
						</th>
					{/each}

					<th class="grid-th th-actions" scope="col" aria-label="Actions"></th>
				</tr>
			</thead>

			<tbody class="grid-tbody">
				{#if useVirtual}
					{#if virtualItems.length > 0}
						<tr style="height:{virtualItems[0].start}px;" aria-hidden="true">
							<td colspan={columns.length + 3}></td>
						</tr>
					{/if}

					{#each virtualItems as vrow (vrow.key)}
						{@const row        = rows[vrow.index]}
						{@const pk         = row?.[pkColumn]}
						{@const lock       = lockForRow(pk)}
						{@const isSelected = selectedRowKeys.has(pk)}
						{@const isMyLock   = lock?.user_id === auth.user?.id}
						<tr class="grid-tr" class:selected={isSelected} class:locked={lock && !isMyLock}
							style="height:{rowHeight}px;">
							<td class="grid-td td-check">
								{#if !row.__isGhost}
									<input type="checkbox" class="grid-checkbox" checked={isSelected}
										onchange={() => toggleRow(pk)} aria-label="Select row" />
								{/if}
							</td>
							<td class="grid-td td-num">
								{#if row.__isGhost}
									<span class="row-num ghost-star">✨</span>
								{:else if lock}
									<LockIndicator {lock} isMe={isMyLock} />
								{:else}
									<span class="row-num">{vrow.index + 1}</span>
								{/if}
							</td>
							{#each columns as col (col)}
								{@const isEditing = editingCell !== null && editingCell.rowIdx === vrow.index && editingCell.col === col}
								{@const display   = formatCellValue(row?.[col])}
								{@const isFk      = fkByColumn.has(col) && row?.[col] != null}
								<td class="grid-td"
									class:editing={isEditing} class:null-cell={display.isNull}
									class:json-cell={display.isJson} class:fk-cell={isFk}
									ondblclick={() => startEdit(vrow.index, col)}
									onclick={isFk ? (e) => openFkPopover(e, col, row?.[col]) : undefined}
									title={wrapText ? undefined : display.text}
								>
									{#if isEditing}
										<!-- svelte-ignore a11y_autofocus -->
										<textarea class="cell-editor" bind:value={editingValue}
											onkeydown={handleCellKeydown} onblur={commitEdit}
											rows={1} autofocus aria-label="Edit {col}"></textarea>
										{#if savingCell}<span class="saving-dot">…</span>{/if}
									{:else if isFk}
										<span class="fk-cell-inner">
											<span class="fk-cell-icon" aria-hidden="true">
												<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9" viewBox="0 0 24 24"
													fill="none" stroke="currentColor" stroke-width="2.5"
													stroke-linecap="round" stroke-linejoin="round">
													<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
													<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
												</svg>
											</span>
											<span class="cell-text">{display.text}</span>
										</span>
									{:else}
										<span class="cell-text">{display.text}</span>
									{/if}
								</td>
							{/each}
							<td class="grid-td td-actions">
								{#if row.__isGhost}
									<div class="ghost-actions">
										<button class="ghost-action-btn ok" onclick={() => onghostsubmit?.(row)} title="Save changes">Save</button>
										<button class="ghost-action-btn cancel" onclick={() => onghostcancel?.()} title="Discard new row">✕</button>
									</div>
								{:else}
									<button class="delete-btn" onclick={() => openDeleteDialog(row)}
										aria-label="Delete row" title="Delete row">
										<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
											fill="none" stroke="currentColor" stroke-width="2"
											stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
											<polyline points="3 6 5 6 21 6"/>
											<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
											<path d="M10 11v6M14 11v6"/>
											<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
										</svg>
									</button>
								{/if}
							</td>
						</tr>
					{/each}

					{#if virtualItems.length > 0}
						{@const last = virtualItems[virtualItems.length - 1]}
						<tr style="height:{totalVirtualH - last.end}px;" aria-hidden="true">
							<td colspan={columns.length + 3}></td>
						</tr>
					{/if}

				{:else}
					{#each rows as row, rowIdx (row[pkColumn] ?? rowIdx)}
						{@const pk         = row[pkColumn]}
						{@const lock       = lockForRow(pk)}
						{@const isSelected = selectedRowKeys.has(pk)}
						{@const isMyLock   = lock?.user_id === auth.user?.id}
						<tr class="grid-tr" class:selected={isSelected} class:locked={lock && !isMyLock}>
							<td class="grid-td td-check">
								{#if !row.__isGhost}
									<input type="checkbox" class="grid-checkbox" checked={isSelected}
										onchange={() => toggleRow(pk)} aria-label="Select row" />
								{/if}
							</td>
							<td class="grid-td td-num">
								{#if row.__isGhost}
									<span class="row-num ghost-star">✨</span>
								{:else if lock}
									<LockIndicator {lock} isMe={isMyLock} />
								{:else}
									<span class="row-num">{rowIdx + 1}</span>
								{/if}
							</td>
							{#each columns as col (col)}
								{@const isEditing = editingCell !== null && editingCell.rowIdx === rowIdx && editingCell.col === col}
								{@const display   = formatCellValue(row[col])}
								{@const isFk      = fkByColumn.has(col) && row[col] != null}
								<td class="grid-td"
									class:editing={isEditing} class:null-cell={display.isNull}
									class:json-cell={display.isJson} class:fk-cell={isFk}
									ondblclick={() => startEdit(rowIdx, col)}
									onclick={isFk ? (e) => openFkPopover(e, col, row[col]) : undefined}
									title={wrapText ? undefined : display.text}
								>
									{#if isEditing}
										<!-- svelte-ignore a11y_autofocus -->
										<textarea class="cell-editor" bind:value={editingValue}
											onkeydown={handleCellKeydown} onblur={commitEdit}
											rows={1} autofocus aria-label="Edit {col}"></textarea>
									{:else if isFk}
										<span class="fk-cell-inner">
											<span class="fk-cell-icon" aria-hidden="true">
												<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9" viewBox="0 0 24 24"
													fill="none" stroke="currentColor" stroke-width="2.5"
													stroke-linecap="round" stroke-linejoin="round">
													<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
													<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
												</svg>
											</span>
											<span class="cell-text">{display.text}</span>
										</span>
									{:else}
										<span class="cell-text">{display.text}</span>
									{/if}
								</td>
							{/each}
							<td class="grid-td td-actions">
								{#if row.__isGhost}
									<div class="ghost-actions">
										<button class="ghost-action-btn ok" onclick={() => onghostsubmit?.(row)} title="Save changes">Save</button>
										<button class="ghost-action-btn cancel" onclick={() => onghostcancel?.()} title="Discard new row">✕</button>
									</div>
								{:else}
									<button class="delete-btn" onclick={() => openDeleteDialog(row)}
										aria-label="Delete row" title="Delete row">
										<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
											fill="none" stroke="currentColor" stroke-width="2"
											stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
											<polyline points="3 6 5 6 21 6"/>
											<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
											<path d="M10 11v6M14 11v6"/>
											<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
										</svg>
									</button>
								{/if}
							</td>
						</tr>
					{/each}
				{/if}
			</tbody>
		</table>
	{/if}
</div>

<!-- FK popover -->
{#if fkPopover}
	{@const colIdx = fkPopover.fk.columns.indexOf(fkPopover.fkColumn)}
	{@const refCol = fkPopover.fk.ref_columns[colIdx] ?? fkPopover.fk.ref_columns[0]}
	<FkPopover
		{connectionId}
		fromTable={tableName}
		fkColumn={fkPopover.fkColumn}
		fkValue={fkPopover.fkValue}
		refTable={fkPopover.fk.ref_table}
		refColumn={refCol}
		anchorRect={fkPopover.anchorRect}
		onclose={() => (fkPopover = null)}
	/>
{/if}

<!-- Single-row delete confirm -->
<ConfirmDialog
	open={deleteConfirmRow !== null}
	title="Delete row?"
	confirmLabel="Delete row"
	loading={deletingRow}
	onconfirm={confirmDeleteRow}
	oncancel={() => (deleteConfirmRow = null)}
>
	<div class="delete-body">
		<p class="delete-desc">
			This will permanently remove this row from <code>{tableName}</code>.
		</p>

		<!-- Cascade warning + toggle (only shown when there are inbound cascades) -->
		{#if inboundCascades.length > 0}
			<div class="cascade-box" class:cascade-active={deleteWithCascade}>
				<div class="cascade-header">
					<div class="cascade-header-left">
						<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
							<line x1="12" y1="9" x2="12" y2="13"/>
							<line x1="12" y1="17" x2="12.01" y2="17"/>
						</svg>
						<span>Cascade delete</span>
					</div>
					<!-- Toggle -->
					<button
						class="cascade-toggle"
						class:on={deleteWithCascade}
						role="switch"
						aria-checked={deleteWithCascade}
						onclick={() => (deleteWithCascade = !deleteWithCascade)}
						aria-label="Toggle cascade delete"
					>
						<span class="cascade-toggle-thumb"></span>
					</button>
				</div>

				<ul class="cascade-list">
					{#each inboundCascades as c (c.table)}
						<li>
							<code class="cascade-table">{c.table}</code>
							<span class="cascade-via">via <code>{c.fk.columns.join(', ')}</code></span>
						</li>
					{/each}
				</ul>

				{#if deleteWithCascade}
					<p class="cascade-on-note">
						Cascade is <strong>on</strong> — related rows in the tables above will also be deleted.
					</p>
				{:else}
					<p class="cascade-off-note">
						Cascade is <strong>off</strong> — if the DB enforces referential integrity this delete may fail.
					</p>
				{/if}
			</div>
		{/if}
	</div>
</ConfirmDialog>

<style>
	.ghost-actions {
		display: flex; align-items: center; gap: 4px; padding-right: 4px;
	}
	.ghost-action-btn {
		background: none; border: 1px solid transparent; border-radius: 4px; cursor: pointer;
		font-size: 0.6rem; font-weight: 600; padding: 2px 6px; color: var(--text-muted); transition: all 100ms;
	}
	.ghost-action-btn.ok { color: var(--dv-success); border-color: color-mix(in srgb, var(--dv-success) 30%, transparent); }
	.ghost-action-btn.ok:hover { background: color-mix(in srgb, var(--dv-success) 10%, transparent); }
	.ghost-action-btn.cancel {
		padding: 2px 4px;
	}
	.ghost-action-btn.cancel:hover { color: var(--dv-danger); }
	.ghost-star { color: var(--brand); font-size: 0.6rem; }

	/* ── Controls ── */
	.grid-controls {
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 4px 8px;
		border-bottom: 1px solid var(--border);
		background: var(--surface-subtle);
		flex-shrink: 0;
		min-height: 34px;
	}

	.ctrl-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 8px;
		height: 26px;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 80ms, color 80ms, border-color 80ms;
		white-space: nowrap;
	}
	.ctrl-btn:hover { background: var(--surface); color: var(--text-secondary); border-color: var(--border); }
	.ctrl-btn.active { background: var(--brand-subtle); color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); }

	.ctrl-sep { width: 1px; height: 16px; background: var(--border); margin: 0 4px; flex-shrink: 0; }

	.ctrl-fk-badge {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 2px 7px;
		height: 22px;
		background: color-mix(in srgb, var(--dv-relation) 10%, transparent);
		color: var(--dv-relation);
		border: 1px solid color-mix(in srgb, var(--dv-relation) 25%, transparent);
		border-radius: var(--radius-sm);
		font-size: 0.625rem;
		font-weight: 600;
		cursor: default;
	}

	.resize-hint { font-size: 0.625rem; font-family: var(--font-mono); color: var(--brand); padding-left: 6px; }

	/* ── Grid ── */
	.grid-wrap {
		flex: 1;
		overflow: auto;
		position: relative;
		background: var(--surface);
		min-height: 0;
		overscroll-behavior: contain;
	}

	.grid-table { border-collapse: collapse; table-layout: fixed; }

	.grid-thead { position: sticky; top: 0; z-index: 20; background: var(--surface-subtle); }

	.grid-th {
		height: 33px;
		padding: 0 0 0 8px;
		border-bottom: 2px solid var(--border-strong);
		border-right: 1px solid var(--border);
		text-align: left;
		font-size: 0.6875rem;
		font-weight: 600;
		color: var(--text-secondary);
		overflow: hidden;
		user-select: none;
		position: relative;
	}

	.fk-col-header { background: color-mix(in srgb, var(--dv-relation) 5%, var(--surface-subtle)); }
	.th-check { padding: 0; text-align: center; }
	.th-num   { color: var(--text-muted); font-family: var(--font-mono); font-size: 0.625rem; }

	.th-inner { display: flex; align-items: center; gap: 4px; overflow: hidden; padding-right: 14px; }
	.th-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.pk-icon  { font-size: 0.5625rem; flex-shrink: 0; }
	.fk-th-icon { flex-shrink: 0; color: var(--dv-relation); display: flex; align-items: center; }

	.th-fit-btn {
		flex-shrink: 0; background: none; border: none; padding: 0 2px; cursor: pointer;
		font-size: 0.625rem; color: var(--text-muted); opacity: 0;
		transition: opacity 80ms, color 80ms; line-height: 1;
	}
	.grid-th:hover .th-fit-btn { opacity: 1; }
	.th-fit-btn:hover { color: var(--brand); }

	.resize-handle {
		position: absolute; top: 0; right: 0; width: 5px; height: 100%;
		cursor: col-resize; background: transparent; transition: background 80ms; z-index: 2;
	}
	.resize-handle:hover, .resize-handle.is-resizing { background: var(--brand); }

	/* ── Rows ── */
	.grid-tr { border-bottom: 1px solid var(--border); transition: background 50ms; }
	.grid-tr:hover                { background: color-mix(in srgb, var(--brand) 3%, transparent); }
	.grid-tr:hover .delete-btn    { opacity: 1; }
	.grid-tr.selected             { background: var(--brand-subtle); }
	.grid-tr.selected:hover       { background: color-mix(in srgb, var(--brand) 8%, transparent); }
	.grid-tr.locked               { background: color-mix(in srgb, var(--warning) 6%, transparent); }

	/* ── Cells ── */
	.grid-td {
		height: 33px; padding: 0 8px;
		border-right: 1px solid var(--border);
		font-size: 0.75rem; font-family: var(--font-mono);
		color: var(--text-primary); overflow: hidden;
		white-space: nowrap; vertical-align: middle; position: relative;
	}

	.grid-td.fk-cell { cursor: pointer; background: color-mix(in srgb, var(--dv-relation) 4%, transparent); }
	.grid-td.fk-cell:hover { background: color-mix(in srgb, var(--dv-relation) 10%, transparent); }

	.fk-cell-inner { display: flex; align-items: center; gap: 5px; overflow: hidden; }
	.fk-cell-icon { flex-shrink: 0; color: var(--dv-relation); opacity: 0.7; display: flex; align-items: center; }

	.wrap-text .grid-td { white-space: pre-wrap; word-break: break-word; height: auto; min-height: 33px; vertical-align: top; padding-top: 7px; }
	.compact-rows .grid-td { height: 28px; font-size: 0.6875rem; }
	.compact-rows .grid-th { height: 28px; }

	.grid-td:not(.fk-cell):hover { background: color-mix(in srgb, var(--brand) 3%, transparent); }
	.grid-td.editing { padding: 0; overflow: visible; z-index: 10; }
	.grid-td.null-cell .cell-text { color: var(--text-muted); font-style: italic; opacity: 0.55; }
	.grid-td.json-cell .cell-text { color: var(--dv-index); }

	.td-check   { text-align: center; padding: 0; background: var(--surface-subtle); }
	.td-num     { text-align: right; padding: 0 6px; font-size: 0.625rem; color: var(--text-muted); background: var(--surface-subtle); font-family: var(--font-mono); }
	.td-actions { text-align: center; padding: 0; background: var(--surface-subtle); position: sticky; right: 0; border-left: 1px solid var(--border); }

	.grid-checkbox { width: 14px; height: 14px; cursor: pointer; accent-color: var(--brand); }
	.row-num { font-family: var(--font-mono); font-size: 0.625rem; color: var(--text-muted); }
	.cell-text { display: block; overflow: hidden; text-overflow: ellipsis; white-space: inherit; }

	.cell-editor {
		width: 100%; min-height: 32px; max-height: 200px; padding: 4px 8px;
		font-family: var(--font-mono); font-size: 0.75rem;
		color: var(--text-primary); background: var(--surface);
		border: 2px solid var(--brand); outline: none; resize: vertical;
		box-shadow: 0 4px 16px rgba(79, 124, 255, 0.2);
		position: absolute; top: 0; left: 0; right: 0; z-index: 10;
	}

	.saving-dot {
		position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
		font-size: 0.75rem; color: var(--brand);
		animation: pulse-dot 1s ease-in-out infinite;
	}

	.delete-btn {
		width: 26px; height: 26px; display: flex; align-items: center; justify-content: center;
		margin: 0 auto; background: none; border: none; cursor: pointer;
		color: var(--text-muted); border-radius: var(--radius-sm); opacity: 0;
		transition: opacity 80ms, color 80ms, background 80ms;
	}
	.grid-tr:hover .delete-btn, .delete-btn:focus-visible { opacity: 1; }
	.delete-btn:hover { color: var(--error); background: var(--error-subtle); }

	/* ── Empty / loading ── */
	.grid-empty {
		display: flex; flex-direction: column; align-items: center; justify-content: center;
		gap: 10px; height: 300px; color: var(--text-muted); font-size: 0.875rem; opacity: 0.6;
	}
	.grid-empty p { font-size: 0.75rem; margin: 0; }

	.grid-loading { display: flex; flex-direction: column; }
	.grid-loading-header { display: flex; height: 33px; border-bottom: 2px solid var(--border); background: var(--surface-subtle); }
	.gl-header-cell { flex: 1; min-width: 100px; border-right: 1px solid var(--border); }
	.grid-loading-row { display: flex; height: 33px; border-bottom: 1px solid var(--border); }
	.gl-cell { flex: 1; min-width: 100px; padding: 8px 10px; border-right: 1px solid var(--border); display: flex; align-items: center; }
	.gl-shimmer {
		height: 10px; width: 60%; border-radius: 999px;
		background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
		background-size: 200% 100%;
		animation: skeleton-shimmer 1.5s ease-in-out infinite;
	}

	/* ── Delete dialog content ── */
	.delete-body { display: flex; flex-direction: column; gap: 12px; }

	.delete-desc {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		margin: 0;
		line-height: 1.5;
	}

	/* Cascade box */
	.cascade-box {
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		overflow: hidden;
		transition: border-color 150ms;
	}

	.cascade-box.cascade-active {
		border-color: color-mix(in srgb, var(--error) 40%, transparent);
	}

	.cascade-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
		background: var(--surface-subtle);
		border-bottom: 1px solid var(--border);
		font-size: 0.75rem;
		color: var(--text-secondary);
		font-weight: 500;
	}

	.cascade-header-left {
		display: flex;
		align-items: center;
		gap: 7px;
		color: var(--warning);
	}

	/* Toggle switch */
	.cascade-toggle {
		position: relative;
		width: 32px;
		height: 18px;
		border-radius: 999px;
		background: var(--border-strong);
		border: none;
		cursor: pointer;
		padding: 0;
		transition: background 180ms;
		flex-shrink: 0;
	}

	.cascade-toggle.on { background: var(--error); }

	.cascade-toggle-thumb {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 14px;
		height: 14px;
		border-radius: 50%;
		background: white;
		box-shadow: 0 1px 3px rgba(0,0,0,0.2);
		transition: transform 180ms var(--ease-out);
	}

	.cascade-toggle.on .cascade-toggle-thumb { transform: translateX(14px); }

	.cascade-list {
		list-style: none;
		padding: 8px 12px;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.cascade-list li {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--text-secondary);
	}

	.cascade-table {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		font-weight: 600;
		color: var(--text-primary);
		background: none;
		border: none;
		padding: 0;
	}

	.cascade-via {
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.cascade-via code {
		background: none;
		border: none;
		padding: 0;
		font-size: 0.625rem;
		color: var(--text-muted);
	}

	.cascade-on-note,
	.cascade-off-note {
		font-size: 0.6875rem;
		margin: 0;
		padding: 7px 12px;
		border-top: 1px solid var(--border);
		line-height: 1.5;
	}

	.cascade-on-note {
		color: var(--error);
		background: var(--error-subtle);
	}

	.cascade-on-note strong { font-weight: 600; color: var(--error); }

	.cascade-off-note {
		color: var(--text-muted);
		background: var(--surface-subtle);
	}

	.cascade-off-note strong { font-weight: 600; color: var(--text-secondary); }
</style>
