<!-- src/routes/(app)/connections/[conn_id]/tables/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { listTablesMeta, type TableMeta } from '$lib/api/tables';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	import TableCard from '$lib/components/schema/TableCard.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';

	const connId = $derived($page.params.conn_id ?? '');

	let tables     = $state<TableMeta[]>([]);
	let loading    = $state(true);
	let error      = $state('');
	let search     = $state('');
	let typeFilter = $state<'all' | 'table' | 'view'>('all');

	const filtered = $derived(() => {
		let list = tables;

		if (typeFilter === 'table') {
			list = list.filter(t => t.table_type === 'BASE TABLE');
		} else if (typeFilter === 'view') {
			list = list.filter(t => t.table_type !== 'BASE TABLE');
		}

		if (search.trim()) {
			const q = search.trim().toLowerCase();
			list = list.filter(t => t.table_name.toLowerCase().includes(q));
		}

		return list;
	});

	const counts = $derived({
		all:   tables.length,
		table: tables.filter(t => t.table_type === 'BASE TABLE').length,
		view:  tables.filter(t => t.table_type !== 'BASE TABLE').length,
	});

	async function load() {
		if (!connId) return;
		loading = true;
		error = '';
		try {
			const res = await listTablesMeta(connId);
			tables = res.tables;
		} catch {
			error = 'Could not load tables. Please try again.';
			toasts.error('Failed to load tables');
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		load();
	});

	const conn = $derived(workspace.connection);
</script>

<svelte:head>
	<title>Tables — {conn?.name ?? 'Connection'} — Calyphant</title>
</svelte:head>

<div class="tables-page">
	<!-- ── Header ── -->
	<header class="tables-header">
		<div class="tables-header-left">
			<h1 class="tables-title">Tables</h1>
			{#if !loading}
				<span class="tables-count">{counts.all} objects</span>
			{/if}
		</div>

		<div class="tables-header-right">
			<!-- Type filter tabs -->
			<div class="type-tabs" role="tablist" aria-label="Filter by type">
				{#each ([
					['all',   'All',    counts.all],
					['table', 'Tables', counts.table],
					['view',  'Views',  counts.view],
				] as const) as [val, label, count] (val)}
					<button
						class="type-tab"
						class:active={typeFilter === val}
						role="tab"
						aria-selected={typeFilter === val}
						onclick={() => (typeFilter = val)}
					>
						{label}
						{#if !loading}
							<span class="type-tab-count">{count}</span>
						{/if}
					</button>
				{/each}
			</div>

			<!-- Search -->
			<div class="tables-search-wrap">
				<svg class="tables-search-icon" xmlns="http://www.w3.org/2000/svg" width="13" height="13"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
				</svg>
				<input
					type="search"
					class="input tables-search"
					placeholder="Search tables…"
					bind:value={search}
					aria-label="Search tables"
				/>
			</div>

			<button class="btn btn-ghost btn-sm" onclick={load} aria-label="Refresh tables">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="23 4 23 10 17 10"/>
					<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
				</svg>
			</button>
		</div>
	</header>

	<!-- ── Content ── -->
	<main class="tables-content">
		{#if loading}
			<div class="tables-grid">
				{#each Array.from({ length: 12 }) as _, i (i)}
					<div class="table-card-skeleton">
						<div class="sk-row">
							<Skeleton width="8px" height="8px" radius="50%" />
							<Skeleton width="55%" height="14px" />
							<Skeleton width="48px" height="18px" radius="999px" />
						</div>
						<div class="sk-row">
							<Skeleton width="70px" height="11px" />
							<Skeleton width="50px" height="11px" />
							<Skeleton width="40px" height="11px" />
						</div>
					</div>
				{/each}
			</div>

		{:else if error}
			<EmptyState title="Failed to load tables" description={error}>
				{#snippet icon()}
					<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="1.5"
						stroke-linecap="round" stroke-linejoin="round">
						<circle cx="12" cy="12" r="10"/>
						<line x1="12" y1="8" x2="12" y2="12"/>
						<line x1="12" y1="16" x2="12.01" y2="16"/>
					</svg>
				{/snippet}
				{#snippet action()}
					<button class="btn btn-secondary" onclick={load}>Try again</button>
				{/snippet}
			</EmptyState>

		{:else if tables.length === 0}
			<EmptyState
				title="No tables yet"
				description="This database has no tables in the public schema."
			>
				{#snippet icon()}
					<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="1.3"
						stroke-linecap="round" stroke-linejoin="round">
						<path d="M3 3h18v18H3z"/>
						<path d="M3 9h18M3 15h18M9 3v18"/>
					</svg>
				{/snippet}
				{#snippet action()}
					<a href="/connections/{connId}/schema" class="btn btn-primary">
						Create a Table
					</a>
				{/snippet}
			</EmptyState>

		{:else if filtered().length === 0}
			<EmptyState
				title="No matches"
				description={`No tables match "${search}".`}
			/>

		{:else}
			<div class="tables-grid">
				{#each filtered() as table (table.table_name)}
					<TableCard {table} connectionId={connId} />
				{/each}
			</div>
		{/if}
	</main>

	<!-- ── Footer info ── -->
	{#if !loading && tables.length > 0}
		<footer class="tables-footer">
			<span>
				Showing <strong>{filtered().length}</strong> of <strong>{tables.length}</strong> objects
			</span>
			{#if search || typeFilter !== 'all'}
				<button
					class="tables-clear-btn"
					onclick={() => { search = ''; typeFilter = 'all'; }}
				>
					Clear filters
				</button>
			{/if}
		</footer>
	{/if}
</div>

<style>
	.tables-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
	}

	/* ── Header ── */
	.tables-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 20px 24px 16px;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		flex-shrink: 0;
		flex-wrap: wrap;
	}

	.tables-header-left {
		display: flex;
		align-items: baseline;
		gap: 10px;
	}

	.tables-title {
		font-size: 1.125rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--text-primary);
	}

	.tables-count {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.tables-header-right {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	/* ── Type filter tabs ── */
	.type-tabs {
		display: flex;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 2px;
		gap: 1px;
	}

	.type-tab {
		display: flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		background: none;
		border: none;
		border-radius: calc(var(--radius-md) - 2px);
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 100ms ease, color 100ms ease;
	}

	.type-tab:hover { color: var(--text-primary); }

	.type-tab.active {
		background: var(--surface);
		color: var(--text-primary);
		box-shadow: var(--shadow-xs);
	}

	.type-tab-count {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 5px;
		color: var(--text-muted);
		line-height: 1.6;
	}

	.type-tab.active .type-tab-count {
		background: var(--brand-subtle);
		border-color: color-mix(in srgb, var(--brand) 25%, transparent);
		color: var(--brand);
	}

	/* ── Search ── */
	.tables-search-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}

	.tables-search-icon {
		position: absolute;
		left: 10px;
		color: var(--text-muted);
		pointer-events: none;
	}

	.tables-search {
		padding-left: 30px;
		width: 200px;
		font-size: 0.8125rem;
	}

	/* ── Content ── */
	.tables-content {
		flex: 1;
		overflow-y: auto;
		padding: 20px 24px;
	}

	.tables-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
		gap: 12px;
	}

	/* Skeleton card */
	.table-card-skeleton {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 16px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
	}

	.sk-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	/* ── Footer ── */
	.tables-footer {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 24px;
		border-top: 1px solid var(--border);
		background: var(--surface);
		font-size: 0.75rem;
		color: var(--text-muted);
		flex-shrink: 0;
	}

	.tables-footer strong {
		color: var(--text-secondary);
		font-weight: 500;
	}

	.tables-clear-btn {
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		font-size: 0.75rem;
		color: var(--brand);
		transition: color 100ms ease;
	}

	.tables-clear-btn:hover { color: var(--brand-hover); }

	/* ── Responsive ── */
	@media (max-width: 640px) {
		.tables-header { flex-direction: column; align-items: flex-start; }
		.tables-header-right { width: 100%; }
		.tables-search { width: 100%; }
		.tables-grid { grid-template-columns: 1fr; }
	}
</style>