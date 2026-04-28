<!-- src/lib/components/query-editor/QueryResultTable.svelte -->
<script lang="ts">
	import type { QueryResult } from '$lib/api/query';
	import { formatCellValue } from '$lib/utils/format';
	import { copyToClipboard } from '$lib/utils/clipboard';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		result: QueryResult;
		maxHeight?: string;
	}

	let { result, maxHeight = '100%' }: Props = $props();

	type SortDir = 'asc' | 'desc' | null;
	let sortCol: string | null = $state(null);
	let sortDir: SortDir = $state(null);

	const sorted = $derived(() => {
		if (!sortCol || !sortDir) return result.rows;
		return [...result.rows].sort((a, b) => {
			const av = a[sortCol!];
			const bv = b[sortCol!];
			if (av == null && bv == null) return 0;
			if (av == null) return 1;
			if (bv == null) return -1;
			const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
			return sortDir === 'asc' ? cmp : -cmp;
		});
	});

	function toggleSort(col: string) {
		if (sortCol !== col) { sortCol = col; sortDir = 'asc'; }
		else if (sortDir === 'asc') sortDir = 'desc';
		else { sortCol = null; sortDir = null; }
	}

	async function copyCell(value: unknown) {
		const { text } = formatCellValue(value);
		await copyToClipboard(text);
		toasts.success('Copied to clipboard');
	}

	async function copyRow(row: Record<string, unknown>) {
		await copyToClipboard(JSON.stringify(row, null, 2));
		toasts.success('Row copied as JSON');
	}

	async function copyTable() {
		const header = result.columns.join('\t');
		const rows   = result.rows.map(r => result.columns.map(c => formatCellValue(r[c]).text).join('\t')).join('\n');
		await copyToClipboard(header + '\n' + rows);
		toasts.success(`${result.rows.length} rows copied as TSV`);
	}
</script>

<div class="qrt-wrap" style="max-height:{maxHeight};">
	<!-- Toolbar row -->
	<div class="qrt-header">
		<span class="qrt-meta">
			{result.rows.length.toLocaleString()}{result.truncated ? '+' : ''} rows
			· {result.columns.length} columns
			{#if result.truncated}
				<span class="qrt-truncated">
					<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
					</svg>
					Results truncated
				</span>
			{/if}
		</span>
		<button class="qrt-copy-btn" onclick={copyTable} title="Copy all as TSV">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
				<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
			</svg>
			Copy TSV
		</button>
	</div>

	<!-- Table -->
	<div class="qrt-scroll">
		<table class="qrt-table" role="grid">
			<thead class="qrt-thead">
				<tr>
					<th class="qrt-th qrt-th-row" scope="col" aria-label="Row number">#</th>
					{#each result.columns as col (col)}
						<th
							class="qrt-th"
							scope="col"
							aria-sort={sortCol === col ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
						>
							<button
								class="qrt-th-btn"
								onclick={() => toggleSort(col)}
								title="Sort by {col}"
							>
								<span class="qrt-th-label">{col}</span>
								<span class="qrt-sort-icon" aria-hidden="true">
									{#if sortCol === col && sortDir === 'asc'}
										↑
									{:else if sortCol === col && sortDir === 'desc'}
										↓
									{:else}
										⇅
									{/if}
								</span>
							</button>
						</th>
					{/each}
				</tr>
			</thead>
			<tbody class="qrt-tbody">
				{#each sorted() as row, i (i)}
					<tr
						class="qrt-tr"
						oncontextmenu={(e) => { e.preventDefault(); copyRow(row); }}
						title="Right-click to copy row as JSON"
					>
						<td class="qrt-td qrt-td-row">{i + 1}</td>
						{#each result.columns as col (col)}
							{@const display = formatCellValue(row[col])}
							<td
								class="qrt-td"
								class:null-cell={display.isNull}
								class:json-cell={display.isJson}
								title={display.text}
								ondblclick={() => copyCell(row[col])}
							>
								<span class="qrt-cell-text">{display.text}</span>
							</td>
						{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<style>
	.qrt-wrap {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		background: var(--surface);
	}

	.qrt-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 6px 12px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
		background: var(--surface-subtle);
	}

	.qrt-meta {
		font-size: 0.6875rem;
		color: var(--text-muted);
		display: flex;
		align-items: center;
		gap: 6px;
		font-family: var(--font-mono);
	}

	.qrt-truncated {
		display: flex;
		align-items: center;
		gap: 4px;
		color: var(--warning);
	}

	.qrt-copy-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 8px;
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-size: 0.625rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: color 100ms ease, background 100ms ease;
	}

	.qrt-copy-btn:hover { color: var(--text-primary); background: var(--surface); }

	.qrt-scroll {
		flex: 1;
		overflow: auto;
	}

	.qrt-table {
		border-collapse: collapse;
		font-size: 0.75rem;
		font-family: var(--font-mono);
		width: 100%;
	}

	.qrt-thead { position: sticky; top: 0; z-index: 10; background: var(--surface-subtle); }

	.qrt-th {
		padding: 0;
		border-bottom: 2px solid var(--border-strong);
		border-right: 1px solid var(--border);
		text-align: left;
		white-space: nowrap;
		min-width: 80px;
		user-select: none;
	}

	.qrt-th-row {
		width: 40px;
		min-width: 40px;
		text-align: right;
		padding: 0 8px;
		font-size: 0.625rem;
		color: var(--text-muted);
	}

	.qrt-th-btn {
		display: flex;
		align-items: center;
		gap: 4px;
		width: 100%;
		padding: 6px 10px;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 600;
		font-family: var(--font-mono);
		color: var(--text-secondary);
		letter-spacing: 0.02em;
		transition: background 80ms ease, color 80ms ease;
	}

	.qrt-th-btn:hover { background: var(--surface); color: var(--text-primary); }

	.qrt-th-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

	.qrt-sort-icon {
		flex-shrink: 0;
		font-size: 0.625rem;
		color: var(--text-muted);
		opacity: 0.6;
	}

	.qrt-tr {
		border-bottom: 1px solid var(--border);
		transition: background 50ms ease;
	}

	.qrt-tr:hover { background: color-mix(in srgb, var(--brand) 3%, transparent); }

	.qrt-td {
		padding: 5px 10px;
		border-right: 1px solid var(--border);
		color: var(--text-primary);
		overflow: hidden;
		max-width: 300px;
		vertical-align: middle;
	}

	.qrt-td-row {
		font-size: 0.625rem;
		color: var(--text-muted);
		text-align: right;
		background: var(--surface-subtle);
		padding: 5px 6px 5px 8px;
		width: 40px;
		user-select: none;
	}

	.qrt-td.null-cell .qrt-cell-text {
		color: var(--text-muted);
		font-style: italic;
		opacity: 0.55;
	}

	.qrt-td.json-cell .qrt-cell-text {
		color: var(--dv-index);
	}

	.qrt-cell-text {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.qrt-td:hover .qrt-cell-text {
		cursor: copy;
	}
</style>
