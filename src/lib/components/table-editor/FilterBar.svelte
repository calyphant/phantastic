<!-- src/lib/components/table-editor/FilterBar.svelte -->
<script lang="ts">
	import type { RowFilter, FilterOperator } from '$lib/api/tables';

	interface Props {
		columns: string[];
		filters: RowFilter[];
		onchange: (filters: RowFilter[]) => void;
	}

	let { columns, filters, onchange }: Props = $props();

	const OPERATORS: { value: FilterOperator; label: string; noValue?: boolean }[] = [
		{ value: 'eq',         label: '=' },
		{ value: 'neq',        label: '≠' },
		{ value: 'gt',         label: '>' },
		{ value: 'gte',        label: '≥' },
		{ value: 'lt',         label: '<' },
		{ value: 'lte',        label: '≤' },
		{ value: 'like',       label: 'like' },
		{ value: 'ilike',      label: 'ilike' },
		{ value: 'is_null',    label: 'is null',     noValue: true },
		{ value: 'is_not_null',label: 'is not null', noValue: true },
		{ value: 'in',         label: 'in (csv)' },
	];

	function addFilter() {
		onchange([...filters, { column: columns[0] ?? '', operator: 'eq', value: '' }]);
	}

	function removeFilter(i: number) {
		onchange(filters.filter((_, idx) => idx !== i));
	}

	function updateFilter(i: number, patch: Partial<RowFilter>) {
		const next = filters.map((f, idx) => idx === i ? { ...f, ...patch } : f);
		onchange(next);
	}

	function clearAll() {
		onchange([]);
	}

	const opMeta = (op: FilterOperator) => OPERATORS.find(o => o.value === op);
</script>

<div class="filter-bar" role="region" aria-label="Row filters">
	<div class="filter-bar-inner">
		<span class="filter-bar-label">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
			</svg>
			Filters
		</span>

		<div class="filter-pills">
			{#each filters as filter, i (i)}
				<div class="filter-pill">
					<!-- Column -->
					<select
						class="filter-select filter-select-col"
						value={filter.column}
						onchange={(e) => updateFilter(i, { column: (e.target as HTMLSelectElement).value })}
						aria-label="Filter column"
					>
						{#each columns as col (col)}
							<option value={col}>{col}</option>
						{/each}
					</select>

					<!-- Operator -->
					<select
						class="filter-select filter-select-op"
						value={filter.operator}
						onchange={(e) => updateFilter(i, { operator: (e.target as HTMLSelectElement).value as FilterOperator })}
						aria-label="Filter operator"
					>
						{#each OPERATORS as op (op.value)}
							<option value={op.value}>{op.label}</option>
						{/each}
					</select>

					<!-- Value -->
					{#if !opMeta(filter.operator)?.noValue}
						<input
							type="text"
							class="filter-input"
							placeholder="value"
							value={String(filter.value ?? '')}
							oninput={(e) => updateFilter(i, { value: (e.target as HTMLInputElement).value })}
							aria-label="Filter value"
						/>
					{/if}

					<!-- Remove -->
					<button
						class="filter-remove"
						onclick={() => removeFilter(i)}
						aria-label="Remove filter"
					>
						<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2.5"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
						</svg>
					</button>
				</div>
			{/each}

			<button class="filter-add-btn" onclick={addFilter}>
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
				</svg>
				Add filter
			</button>
		</div>

		{#if filters.length > 0}
			<button class="filter-clear-btn" onclick={clearAll}>Clear all</button>
		{/if}
	</div>
</div>

<style>
	.filter-bar {
		border-bottom: 1px solid var(--border);
		background: color-mix(in srgb, var(--brand) 3%, var(--surface));
		flex-shrink: 0;
	}

	.filter-bar-inner {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 12px;
		flex-wrap: wrap;
	}

	.filter-bar-label {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 0.6875rem;
		font-weight: 600;
		color: var(--brand);
		letter-spacing: 0.04em;
		text-transform: uppercase;
		flex-shrink: 0;
	}

	.filter-pills {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
		flex: 1;
	}

	.filter-pill {
		display: flex;
		align-items: center;
		gap: 0;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		overflow: hidden;
		box-shadow: var(--shadow-xs);
	}

	.filter-select {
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
	}

	.filter-select-col { min-width: 80px; max-width: 140px; }
	.filter-select-op  { min-width: 70px; color: var(--brand); }

	.filter-input {
		border: none;
		border-right: 1px solid var(--border);
		padding: 4px 8px;
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-primary);
		background: none;
		outline: none;
		width: 110px;
		height: 28px;
	}

	.filter-input::placeholder { color: var(--text-muted); }
	.filter-input:focus { background: var(--brand-subtle); }

	.filter-remove {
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

	.filter-remove:hover { color: var(--error); background: var(--error-subtle); }

	.filter-add-btn {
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

	.filter-add-btn:hover {
		color: var(--brand);
		border-color: var(--brand);
		background: var(--brand-subtle);
	}

	.filter-clear-btn {
		margin-left: auto;
		background: none;
		border: none;
		padding: 0 4px;
		font-size: 0.6875rem;
		color: var(--text-muted);
		cursor: pointer;
		transition: color 100ms ease;
		flex-shrink: 0;
	}

	.filter-clear-btn:hover { color: var(--error); }
</style>
