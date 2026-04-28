<!-- src/lib/components/monitoring/IndexUsageTable.svelte -->
<script lang="ts">
	import type { IndexStat } from '$lib/api/monitoring';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		indexes: IndexStat[];
		loading?: boolean;
		restricted?: boolean;
		showUnused?: boolean;
	}

	let { indexes, loading = false, restricted = false, showUnused = false }: Props = $props();

	let sortBy   = $state<'scans' | 'size' | 'name'>('scans');
	let showAll  = $state(false);

	const sorted = $derived(
		[...indexes]
			.filter(i => showUnused ? i.is_unused : true)
			.sort((a, b) => {
				if (sortBy === 'scans') return b.scans - a.scans;
				if (sortBy === 'size')  return b.size_bytes - a.size_bytes;
				return a.index_name.localeCompare(b.index_name);
			})
	);

	const displayed = $derived(showAll ? sorted : sorted.slice(0, 12));
	const unusedCount = $derived(indexes.filter(i => i.is_unused).length);
</script>

<div class="idx-card">
	<div class="idx-header">
		<span class="idx-title">Index Usage</span>
		<div class="idx-header-right">
			{#if unusedCount > 0}
				<button
					class="idx-filter-btn"
					class:active={showUnused}
					onclick={() => (showUnused = !showUnused)}
					aria-pressed={showUnused}
				>
					<span class="idx-unused-dot" aria-hidden="true"></span>
					{unusedCount} unused
				</button>
			{/if}
			<select class="idx-sort-select" bind:value={sortBy} aria-label="Sort by">
				<option value="scans">By scans</option>
				<option value="size">By size</option>
				<option value="name">By name</option>
			</select>
		</div>
	</div>

	{#if loading}
		<div class="idx-table-wrap">
			<table class="data-table">
				<thead>
					<tr>
						<th>Index</th>
						<th>Table</th>
						<th>Scans</th>
						<th>Size</th>
						<th>Type</th>
					</tr>
				</thead>
				<tbody>
					{#each Array(6) as _, i (i)}
						<tr>
							<td><Skeleton width="80%" height="11px" /></td>
							<td><Skeleton width="60%" height="11px" /></td>
							<td><Skeleton width="40px" height="11px" /></td>
							<td><Skeleton width="50px" height="11px" /></td>
							<td><Skeleton width="48px" height="16px" radius="999px" /></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

	{:else if restricted}
		<div class="idx-restricted">
			<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="1.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
				<path d="M7 11V7a5 5 0 0 1 10 0v4"/>
			</svg>
			Requires pg_stat_user_indexes access
		</div>

	{:else if displayed.length === 0}
		<div class="idx-empty">
			{showUnused ? 'No unused indexes detected.' : 'No index data available.'}
		</div>

	{:else}
		<div class="idx-table-wrap">
			<table class="data-table">
				<thead>
					<tr>
						<th>Index</th>
						<th>Table</th>
						<th>
							<button class="idx-th-btn" class:active={sortBy === 'scans'} onclick={() => (sortBy = 'scans')}>
								Scans {sortBy === 'scans' ? '▼' : ''}
							</button>
						</th>
						<th>
							<button class="idx-th-btn" class:active={sortBy === 'size'} onclick={() => (sortBy = 'size')}>
								Size {sortBy === 'size' ? '▼' : ''}
							</button>
						</th>
						<th>Type</th>
					</tr>
				</thead>
				<tbody>
					{#each displayed as idx (idx.index_name)}
						<tr class:unused={idx.is_unused}>
							<td>
								<span class="idx-name" title={idx.index_name}>{idx.index_name}</span>
							</td>
							<td>
								<code class="idx-table">{idx.table_name}</code>
							</td>
							<td>
								<span class="idx-scans" class:zero={idx.scans === 0}>
									{idx.scans.toLocaleString()}
								</span>
							</td>
							<td>
								<span class="idx-size">{idx.size}</span>
							</td>
							<td>
								<div class="idx-badges">
									{#if idx.is_primary}
										<Badge variant="brand">PK</Badge>
									{:else if idx.is_unique}
										<Badge variant="neutral">unique</Badge>
									{/if}
									{#if idx.is_unused}
										<Badge variant="warning">unused</Badge>
									{/if}
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		{#if sorted.length > 12 && !showAll}
			<button class="idx-show-more" onclick={() => (showAll = true)}>
				Show {sorted.length - 12} more indexes →
			</button>
		{/if}
	{/if}
</div>

<style>
	.idx-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		box-shadow: var(--shadow-sm);
	}

	.idx-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 12px 16px;
		border-bottom: 1px solid var(--border);
	}

	.idx-title {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.idx-header-right {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.idx-filter-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 8px;
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 80ms, color 80ms, border-color 80ms;
	}
	.idx-filter-btn:hover { background: var(--surface-subtle); color: var(--text-secondary); }
	.idx-filter-btn.active { background: var(--warning-subtle); color: var(--warning); border-color: color-mix(in srgb, var(--warning) 30%, transparent); }

	.idx-unused-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--warning);
		flex-shrink: 0;
	}

	.idx-sort-select {
		font-size: 0.6875rem;
		padding: 3px 6px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		color: var(--text-secondary);
		cursor: pointer;
		outline: none;
	}

	.idx-table-wrap { overflow-x: auto; }

	.idx-th-btn {
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		font-size: inherit;
		font-weight: inherit;
		color: inherit;
		letter-spacing: inherit;
		text-transform: inherit;
		transition: color 80ms;
	}
	.idx-th-btn:hover { color: var(--text-primary); }
	.idx-th-btn.active { color: var(--brand); }

	:global(.data-table) tr.unused td {
		background: color-mix(in srgb, var(--warning) 4%, transparent);
	}

	.idx-name {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-primary);
		display: block;
		max-width: 220px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.idx-table {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-muted);
		background: none;
		border: none;
		padding: 0;
	}

	.idx-scans {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-primary);
	}
	.idx-scans.zero { color: var(--warning); }

	.idx-size {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.idx-badges { display: flex; gap: 3px; flex-wrap: wrap; }

	.idx-show-more {
		width: 100%;
		padding: 9px;
		background: none;
		border: none;
		border-top: 1px solid var(--border);
		cursor: pointer;
		font-size: 0.75rem;
		color: var(--brand);
		transition: background 80ms;
	}
	.idx-show-more:hover { background: var(--surface-subtle); }

	.idx-restricted, .idx-empty {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 20px 16px;
		font-size: 0.75rem;
		color: var(--text-muted);
		opacity: 0.7;
	}
</style>
