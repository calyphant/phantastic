<!-- src/lib/components/table-editor/FkPopover.svelte -->
<script lang="ts">
	import { queryRows } from '$lib/api/tables';
	import { formatCellValue } from '$lib/utils/format';
	import { goto } from '$app/navigation';

	interface Props {
		connectionId: string;
		fromTable: string;
		fkColumn: string;
		fkValue: unknown;
		refTable: string;
		refColumn: string;
		anchorRect: DOMRect;
		onclose: () => void;
	}

	let {
		connectionId,
		fromTable,
		fkColumn,
		fkValue,
		refTable,
		refColumn,
		anchorRect,
		onclose,
	}: Props = $props();

	// ── Fetch referenced row ─────────────────────────────────────────
	let referencedRow = $state<Record<string, unknown> | null>(null);
	let loading       = $state(true);
	let error         = $state('');

	async function fetchRow() {
		loading = true;
		error   = '';
		try {
			const res = await queryRows(connectionId, refTable, {
				filters: [{ column: refColumn, operator: 'eq', value: fkValue }],
				limit: 1,
			});
			referencedRow = res.rows[0] ?? null;
			if (!referencedRow) error = 'Referenced row not found';
		} catch (e: unknown) {
			error = e instanceof Error ? e.message : 'Failed to fetch referenced row';
		} finally {
			loading = false;
		}
	}

	fetchRow();

	// ── Position near the anchor cell ────────────────────────────────
	const POPOVER_H_ESTIMATE = 280;
	const POPOVER_W          = 300;
	const MARGIN             = 8;

	const top = $derived(() => {
		const below = anchorRect.bottom + MARGIN;
		const above = anchorRect.top - POPOVER_H_ESTIMATE - MARGIN;
		const vh    = typeof window !== 'undefined' ? window.innerHeight : 800;
		return below + POPOVER_H_ESTIMATE > vh
			? `${Math.max(MARGIN, above)}px`
			: `${below}px`;
	});

	const left = $derived(() => {
		const vw    = typeof window !== 'undefined' ? window.innerWidth : 1200;
		const ideal = anchorRect.left;
		return `${Math.min(ideal, vw - POPOVER_W - MARGIN)}px`;
	});

	function navigate() {
		onclose();
		goto(`/connections/${connectionId}/tables/${refTable}`);
	}

	function handleBackdropClick(e: MouseEvent) {
		if ((e.target as HTMLElement).classList.contains('fk-backdrop')) onclose();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') onclose();
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fk-backdrop" onclick={handleBackdropClick} role="presentation" aria-hidden="true"></div>

<div
	class="fk-popover"
	style="top:{top()}; left:{left()}; width:{POPOVER_W}px;"
	role="dialog"
	aria-label="Referenced row in {refTable}"
	aria-modal="false"
>
	<!-- Header -->
	<div class="fk-header">
		<div class="fk-header-left">
			<span class="fk-icon" aria-hidden="true">
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round">
					<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
					<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
				</svg>
			</span>
			<span class="fk-ref-label">
				<span class="fk-table" title="{fromTable}">
					{fromTable}.<span class="fk-col">{fkColumn}</span>
				</span>
				<span class="fk-arrow">→</span>
				<span class="fk-table">
					{refTable}.<span class="fk-col">{refColumn}</span>
				</span>
			</span>
		</div>
		<button class="fk-close" onclick={onclose} aria-label="Close">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
			</svg>
		</button>
	</div>

	<!-- Body -->
	<div class="fk-body">
		{#if loading}
			<div class="fk-loading">
				<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="14" height="14"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
				</svg>
				<span>Fetching row…</span>
			</div>

		{:else if error}
			<div class="fk-error">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="8" x2="12" y2="12"/>
					<line x1="12" y1="16" x2="12.01" y2="16"/>
				</svg>
				{error}
			</div>

		{:else if referencedRow}
			<div class="fk-fields">
				{#each Object.entries(referencedRow) as [key, val] (key)}
					{@const display = formatCellValue(val)}
					<div class="fk-field" class:is-ref={key === refColumn}>
						<span class="fk-field-key" title={key}>
							{#if key === refColumn}
								<span class="fk-ref-dot" aria-hidden="true"></span>
							{/if}
							{key}
						</span>
						<span
							class="fk-field-val"
							class:null-val={display.isNull}
							class:json-val={display.isJson}
							title={display.text}
						>{display.text}</span>
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<!-- Footer -->
	<div class="fk-footer">
		<span class="fk-value-badge">
			{fkColumn} = <code>{String(fkValue)}</code>
		</span>
		<button class="fk-navigate-btn" onclick={navigate}>
			Open {refTable}
			<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="5" y1="12" x2="19" y2="12"/>
				<polyline points="12 5 19 12 12 19"/>
			</svg>
		</button>
	</div>
</div>

<style>
	.fk-backdrop {
		position: fixed;
		inset: 0;
		z-index: calc(var(--z-dropdown) - 1);
		background: transparent;
	}

	.fk-popover {
		position: fixed;
		z-index: var(--z-dropdown);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-xl);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		animation: scale-in 120ms var(--ease-out);
	}

	.fk-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 10px;
		border-bottom: 1px solid var(--border);
		background: var(--surface-subtle);
		gap: 8px;
	}

	.fk-header-left {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	.fk-icon { color: var(--dv-relation); flex-shrink: 0; display: flex; }

	.fk-ref-label {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: 0.6875rem;
		min-width: 0;
		overflow: hidden;
	}

	.fk-col   { font-family: var(--font-mono); color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.fk-arrow { color: var(--text-muted); flex-shrink: 0; }
	.fk-table { font-family: var(--font-mono); color: var(--dv-relation); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

	.fk-close {
		flex-shrink: 0; background: none; border: none; padding: 3px; cursor: pointer;
		color: var(--text-muted); border-radius: var(--radius-sm); display: flex;
		transition: color 80ms, background 80ms;
	}
	.fk-close:hover { color: var(--text-primary); background: var(--border); }

	.fk-body { overflow-y: auto; max-height: 200px; }

	.fk-loading, .fk-error {
		display: flex; align-items: center; gap: 8px;
		padding: 16px 12px; font-size: 0.75rem; color: var(--text-muted);
	}
	.fk-error { color: var(--error); }

	.fk-fields { display: flex; flex-direction: column; }

	.fk-field {
		display: grid;
		grid-template-columns: 40% 60%;
		align-items: center;
		padding: 4px 10px;
		border-bottom: 1px solid var(--border);
		gap: 8px;
		min-height: 26px;
		transition: background 60ms;
	}
	.fk-field:last-child { border-bottom: none; }
	.fk-field:hover { background: var(--surface-subtle); }
	.fk-field.is-ref { background: color-mix(in srgb, var(--dv-relation) 6%, transparent); }

	.fk-field-key {
		display: flex; align-items: center; gap: 5px;
		font-size: 0.6875rem; font-weight: 500;
		color: var(--text-muted); font-family: var(--font-mono);
		overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
	}

	.fk-ref-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--dv-relation); flex-shrink: 0; }

	.fk-field-val {
		font-size: 0.6875rem; font-family: var(--font-mono);
		color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
	}
	.fk-field-val.null-val { color: var(--text-muted); font-style: italic; opacity: 0.6; }
	.fk-field-val.json-val { color: var(--dv-index); }

	.fk-footer {
		display: flex; align-items: center; justify-content: space-between;
		padding: 7px 10px; border-top: 1px solid var(--border);
		background: var(--surface-subtle); gap: 8px;
	}

	.fk-value-badge { font-size: 0.625rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.fk-value-badge code { font-family: var(--font-mono); color: var(--text-secondary); background: none; border: none; padding: 0; }

	.fk-navigate-btn {
		display: inline-flex; align-items: center; gap: 5px;
		padding: 4px 10px;
		background: var(--dv-relation); color: white;
		border: none; border-radius: var(--radius-sm);
		font-size: 0.6875rem; font-weight: 600;
		cursor: pointer; white-space: nowrap; flex-shrink: 0;
		transition: opacity 100ms, transform 80ms;
	}
	.fk-navigate-btn:hover { opacity: 0.88; transform: translateX(1px); }
</style>
