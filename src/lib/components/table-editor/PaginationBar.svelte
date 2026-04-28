<!-- src/lib/components/table-editor/PaginationBar.svelte -->
<script lang="ts">
	import { untrack } from 'svelte';

	interface Props {
		total: number;
		offset: number;
		limit: number;
		loading?: boolean;
		onpage: (offset: number) => void;
		onlimitchange: (limit: number) => void;
	}

	let { total, offset, limit, loading = false, onpage, onlimitchange }: Props = $props();

	const PAGE_SIZES = [25, 50, 100, 250, 500];

	const currentPage  = $derived(Math.floor(offset / limit) + 1);
	const totalPages   = $derived(Math.max(1, Math.ceil(total / limit)));
	const startRow     = $derived(total === 0 ? 0 : offset + 1);
	const endRow       = $derived(Math.min(offset + limit, total));
	const hasPrev      = $derived(offset > 0);
	const hasNext      = $derived(offset + limit < total);

	function goToPage(p: number) {
		const newOffset = (p - 1) * limit;
		onpage(Math.max(0, Math.min(newOffset, (totalPages - 1) * limit)));
	}

	function prev() { if (hasPrev) onpage(Math.max(0, offset - limit)); }
	function next() { if (hasNext) onpage(offset + limit); }
	function first() { onpage(0); }
	function last()  { onpage((totalPages - 1) * limit); }

	// Page input
	let pageInput = $state(untrack(() => String(currentPage)));
	let prevCurrentPage = $state(untrack(() => currentPage));

	$effect.pre(() => {
		if (currentPage !== prevCurrentPage) {
			pageInput = String(currentPage);
			prevCurrentPage = currentPage;
		}
	});

	function handlePageInput(e: KeyboardEvent) {
		if (e.key !== 'Enter') return;
		const p = parseInt(pageInput, 10);
		if (!isNaN(p) && p >= 1 && p <= totalPages) goToPage(p);
		else pageInput = String(currentPage);
	}
</script>

<div class="pagination-bar" aria-label="Pagination">
	<!-- Left: row info -->
	<span class="pg-info">
		{#if total === 0}
			No rows
		{:else}
			{startRow.toLocaleString()}–{endRow.toLocaleString()} of {total.toLocaleString()} rows
		{/if}
	</span>

	<!-- Center: page controls -->
	<div class="pg-controls">
		<button class="pg-btn" onclick={first} disabled={!hasPrev || loading} aria-label="First page">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/>
			</svg>
		</button>
		<button class="pg-btn" onclick={prev} disabled={!hasPrev || loading} aria-label="Previous page">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="15 18 9 12 15 6"/>
			</svg>
		</button>

		<div class="pg-page-input-wrap">
			<input
				type="text"
				class="pg-page-input"
				bind:value={pageInput}
				onkeydown={handlePageInput}
				onblur={() => (pageInput = String(currentPage))}
				aria-label="Page number"
				disabled={loading}
			/>
			<span class="pg-total-pages">/ {totalPages.toLocaleString()}</span>
		</div>

		<button class="pg-btn" onclick={next} disabled={!hasNext || loading} aria-label="Next page">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="9 18 15 12 9 6"/>
			</svg>
		</button>
		<button class="pg-btn" onclick={last} disabled={!hasNext || loading} aria-label="Last page">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/>
			</svg>
		</button>
	</div>

	<!-- Right: page size -->
	<div class="pg-size-wrap">
		<label for="pg-size-select" class="pg-size-label">Rows per page</label>
		<select
			id="pg-size-select"
			class="pg-size-select"
			value={limit}
			onchange={(e) => onlimitchange(Number((e.target as HTMLSelectElement).value))}
			disabled={loading}
		>
			{#each PAGE_SIZES as size (size)}
				<option value={size}>{size}</option>
			{/each}
		</select>
	</div>
</div>

<style>
	.pagination-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 6px 12px;
		border-top: 1px solid var(--border);
		background: var(--surface);
		flex-shrink: 0;
		min-height: 40px;
	}

	.pg-info {
		font-size: 0.6875rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
		min-width: 160px;
	}

	.pg-controls {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	.pg-btn {
		width: 28px;
		height: 28px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		cursor: pointer;
		color: var(--text-secondary);
		transition: background 100ms ease, border-color 100ms ease, color 100ms ease;
	}

	.pg-btn:hover:not(:disabled) {
		background: var(--surface-subtle);
		border-color: var(--border);
		color: var(--text-primary);
	}

	.pg-btn:disabled {
		opacity: 0.3;
		cursor: not-allowed;
	}

	.pg-page-input-wrap {
		display: flex;
		align-items: center;
		gap: 4px;
		margin: 0 4px;
	}

	.pg-page-input {
		width: 44px;
		height: 26px;
		text-align: center;
		font-size: 0.75rem;
		font-family: var(--font-mono);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		color: var(--text-primary);
		padding: 0 4px;
		outline: none;
		transition: border-color 100ms ease;
	}

	.pg-page-input:focus { border-color: var(--brand); }
	.pg-page-input:disabled { opacity: 0.5; }

	.pg-total-pages {
		font-size: 0.6875rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
		white-space: nowrap;
	}

	.pg-size-wrap {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 160px;
		justify-content: flex-end;
	}

	.pg-size-label {
		font-size: 0.6875rem;
		color: var(--text-muted);
		white-space: nowrap;
	}

	.pg-size-select {
		height: 26px;
		padding: 0 6px;
		font-size: 0.75rem;
		font-family: var(--font-mono);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		color: var(--text-primary);
		cursor: pointer;
		outline: none;
	}

	.pg-size-select:disabled { opacity: 0.5; }
</style>
