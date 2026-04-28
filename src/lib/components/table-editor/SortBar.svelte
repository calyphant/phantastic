<!-- src/lib/components/table-editor/SortBar.svelte -->
<script lang="ts">
	import type { RowSort } from '$lib/api/tables';

	interface Props {
		columns: string[];
		sorts: RowSort[];
		onchange: (sorts: RowSort[]) => void;
	}

	let { columns, sorts, onchange }: Props = $props();

	function addSort() {
		const used = new Set(sorts.map(s => s.column));
		const next = columns.find(c => !used.has(c)) ?? columns[0] ?? '';
		onchange([...sorts, { column: next, direction: 'asc' }]);
	}

	function removeSort(i: number) {
		onchange(sorts.filter((_, idx) => idx !== i));
	}

	function updateSort(i: number, patch: Partial<RowSort>) {
		onchange(sorts.map((s, idx) => idx === i ? { ...s, ...patch } : s));
	}

	function clearAll() { onchange([]); }
</script>

<div class="sort-bar" role="region" aria-label="Row sort">
	<div class="sort-bar-inner">
		<span class="sort-bar-label">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="3" y1="6" x2="21" y2="6"/>
				<line x1="6" y1="12" x2="18" y2="12"/>
				<line x1="9" y1="18" x2="15" y2="18"/>
			</svg>
			Sort
		</span>

		<div class="sort-pills">
			{#each sorts as sort, i (i)}
				<div class="sort-pill">
					{#if i > 0}
						<span class="sort-then">then</span>
					{/if}

					<select
						class="sort-select sort-select-col"
						value={sort.column}
						onchange={(e) => updateSort(i, { column: (e.target as HTMLSelectElement).value })}
						aria-label="Sort column"
					>
						{#each columns as col (col)}
							<option value={col}>{col}</option>
						{/each}
					</select>

					<button
						class="sort-dir-btn"
						class:desc={sort.direction === 'desc'}
						onclick={() => updateSort(i, { direction: sort.direction === 'asc' ? 'desc' : 'asc' })}
						aria-label="Toggle sort direction"
						title={sort.direction === 'asc' ? 'Ascending' : 'Descending'}
					>
						{#if sort.direction === 'asc'}
							<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="2.5"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<line x1="12" y1="19" x2="12" y2="5"/>
								<polyline points="5 12 12 5 19 12"/>
							</svg>
							ASC
						{:else}
							<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="2.5"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<line x1="12" y1="5" x2="12" y2="19"/>
								<polyline points="19 12 12 19 5 12"/>
							</svg>
							DESC
						{/if}
					</button>

					<button class="sort-remove" onclick={() => removeSort(i)} aria-label="Remove sort">
						<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2.5"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
						</svg>
					</button>
				</div>
			{/each}

			<button class="sort-add-btn" onclick={addSort} disabled={sorts.length >= columns.length}>
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
				</svg>
				Add sort
			</button>
		</div>

		{#if sorts.length > 0}
			<button class="sort-clear-btn" onclick={clearAll}>Clear</button>
		{/if}
	</div>
</div>

<style>
	.sort-bar {
		border-bottom: 1px solid var(--border);
		background: color-mix(in srgb, var(--dv-index) 3%, var(--surface));
		flex-shrink: 0;
	}

	.sort-bar-inner {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 12px;
		flex-wrap: wrap;
	}

	.sort-bar-label {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 0.6875rem;
		font-weight: 600;
		color: var(--dv-index);
		letter-spacing: 0.04em;
		text-transform: uppercase;
		flex-shrink: 0;
	}

	.sort-pills {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
		flex: 1;
	}

	.sort-then {
		font-size: 0.625rem;
		color: var(--text-muted);
		font-style: italic;
	}

	.sort-pill {
		display: flex;
		align-items: center;
		gap: 0;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		overflow: hidden;
		box-shadow: var(--shadow-xs);
	}

	.sort-select {
		background: none;
		border: none;
		border-right: 1px solid var(--border);
		padding: 4px 6px;
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-primary);
		cursor: pointer;
		outline: none;
		height: 28px;
		min-width: 80px;
		max-width: 140px;
	}

	.sort-dir-btn {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 0 8px;
		height: 28px;
		background: none;
		border: none;
		border-right: 1px solid var(--border);
		cursor: pointer;
		font-size: 0.625rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		color: var(--dv-index);
		transition: background 100ms ease;
	}

	.sort-dir-btn:hover { background: var(--surface-subtle); }
	.sort-dir-btn.desc { color: var(--brand); }

	.sort-remove {
		background: none;
		border: none;
		padding: 0 7px;
		height: 28px;
		cursor: pointer;
		color: var(--text-muted);
		display: flex;
		align-items: center;
		transition: color 100ms ease, background 100ms ease;
	}

	.sort-remove:hover { color: var(--error); background: var(--error-subtle); }

	.sort-add-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 4px 10px;
		height: 28px;
		background: none;
		border: 1px dashed var(--border);
		border-radius: var(--radius-md);
		font-size: 0.6875rem;
		color: var(--text-muted);
		cursor: pointer;
		transition: color 100ms ease, border-color 100ms ease, background 100ms ease;
	}

	.sort-add-btn:disabled { opacity: 0.4; cursor: not-allowed; }
	.sort-add-btn:not(:disabled):hover {
		color: var(--dv-index);
		border-color: var(--dv-index);
		background: color-mix(in srgb, var(--dv-index) 8%, transparent);
	}

	.sort-clear-btn {
		margin-left: auto;
		background: none;
		border: none;
		padding: 0 4px;
		font-size: 0.6875rem;
		color: var(--text-muted);
		cursor: pointer;
		flex-shrink: 0;
		transition: color 100ms ease;
	}

	.sort-clear-btn:hover { color: var(--error); }
</style>
