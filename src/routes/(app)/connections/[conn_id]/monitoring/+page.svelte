<!-- src/routes/(app)/connections/[conn_id]/monitoring/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import {
		getMonitoringOverview,
		getTableStats,
		getCacheStats,
		getConnectionPoolStats,
		getSlowQueries,
		getIndexStats,
		getActiveLocks,
		getBloatStats,
		getIndexRecommendationsWithParams,
		applyIndexRecommendation,
		type MonitoringOverview,
		type TableSizeStat,
		type CacheStats,
		type ConnectionPoolStats,
		type SlowQuery,
		type IndexStat,
		type LockInfo,
		type BloatEntry,
		type IndexRecommendation,
		type MonitoringResult,
	} from '$lib/api/monitoring';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	// Existing components
	import OverviewCards       from '$lib/components/monitoring/OverviewCards.svelte';
	import TableSizeChart      from '$lib/components/monitoring/TableSizeChart.svelte';
	import CacheHitRing        from '$lib/components/monitoring/CacheHitRing.svelte';
	import ConnectionPoolGauge from '$lib/components/monitoring/ConnectionPoolGauge.svelte';
	import SlowQueryList       from '$lib/components/monitoring/SlowQueryList.svelte';
	// New components
	import IndexUsageTable     from '$lib/components/monitoring/IndexUsageTable.svelte';
	import ActiveLocksTable    from '$lib/components/monitoring/ActiveLocksTable.svelte';
	import BloatTable          from '$lib/components/monitoring/BloatTable.svelte';
	import OptimizationSuggestions from '$lib/components/ai/OptimizationSuggestions.svelte';
	import Badge               from '$lib/components/ui/Badge.svelte';
	import Button              from '$lib/components/ui/Button.svelte';

	const connId = $derived($page.params.conn_id as string);

	// ── Tab navigation ────────────────────────────────────────────────
	type Tab = 'overview' | 'indexes' | 'locks' | 'bloat' | 'queries';
	let activeTab = $state<Tab>('overview');

	// ── State ────────────────────────────────────────────────────────
	let overview       = $state<MonitoringOverview | null>(null);
	let tableStats     = $state<TableSizeStat[]>([]);
	let cacheStats     = $state<CacheStats | null>(null);
	let poolStats      = $state<ConnectionPoolStats | null>(null);
	let slowQueries    = $state<SlowQuery[]>([]);
	let indexStats     = $state<IndexStat[]>([]);
	let activeLocks    = $state<LockInfo[]>([]);
	let bloatStats     = $state<BloatEntry[]>([]);
	let recommendations = $state<IndexRecommendation[]>([]);
	let recsNote        = $state('');

	let loadingOverview  = $state(true);
	let loadingTables    = $state(true);
	let loadingCache     = $state(true);
	let loadingPool      = $state(true);
	let loadingSlowQ     = $state(true);
	let loadingIndexes   = $state(false);
	let loadingLocks     = $state(false);
	let loadingBloat     = $state(false);
	let loadingRecs      = $state(false);

	let cacheRestricted  = $state(false);
	let poolRestricted   = $state(false);
	let slowQRestricted  = $state(false);
	let tableRestricted  = $state(false);
	let indexRestricted  = $state(false);
	let lockRestricted   = $state(false);
	let bloatRestricted  = $state(false);

	let recsLoaded      = $state(false);
	let applyingRecId   = $state<string | null>(null);
	let lastRefreshed   = $state<Date | null>(null);
	let refreshing      = $state(false);
	let tabDataLoaded   = $state<Set<Tab>>(new Set());

	// ── Core load ─────────────────────────────────────────────────────
	async function loadOverview() {
		loadingOverview = true;
		try { overview = await getMonitoringOverview(connId); }
		catch { /* silent */ }
		finally { loadingOverview = false; }
	}

	async function loadTableStats() {
		loadingTables = true;
		try {
			const res = await getTableStats(connId);
			tableStats      = res.tables;
			tableRestricted = res.restricted;
		} catch { tableRestricted = true; }
		finally { loadingTables = false; }
	}

	async function loadCache() {
		loadingCache = true;
		try { cacheStats = await getCacheStats(connId); cacheRestricted = false; }
		catch { cacheRestricted = true; cacheStats = null; }
		finally { loadingCache = false; }
	}

	async function loadPool() {
		loadingPool = true;
		try {
			const res = await getConnectionPoolStats(connId);
			if ('restricted' in res && (res as MonitoringResult<ConnectionPoolStats>).restricted) {
				poolRestricted = true; poolStats = null;
			} else if ('data' in res) {
				poolStats = (res as MonitoringResult<ConnectionPoolStats>).data;
				poolRestricted = (res as MonitoringResult<ConnectionPoolStats>).restricted;
			} else {
				poolStats = res as ConnectionPoolStats;
				poolRestricted = false;
			}
		} catch { poolRestricted = true; }
		finally { loadingPool = false; }
	}

	async function loadSlowQueries() {
		loadingSlowQ = true;
		try {
			const res = await getSlowQueries(connId, { limit: 25 });
			slowQueries    = res.queries;
			slowQRestricted = res.restricted;
		} catch { slowQRestricted = true; }
		finally { loadingSlowQ = false; }
	}

	// ── Tab-specific loads ────────────────────────────────────────────
	async function loadIndexes() {
		if (tabDataLoaded.has('indexes')) return;
		loadingIndexes = true;
		try {
			const res = await getIndexStats(connId);
			indexStats     = res.indexes;
			indexRestricted = res.restricted;
		} catch { indexRestricted = true; }
		finally { loadingIndexes = false; tabDataLoaded = new Set([...tabDataLoaded, 'indexes']); }
	}

	async function loadLocks() {
		if (tabDataLoaded.has('locks')) return;
		loadingLocks = true;
		try {
			const res = await getActiveLocks(connId);
			activeLocks   = res.locks;
			lockRestricted = res.restricted;
		} catch { lockRestricted = true; }
		finally { loadingLocks = false; tabDataLoaded = new Set([...tabDataLoaded, 'locks']); }
	}

	async function loadBloat() {
		if (tabDataLoaded.has('bloat')) return;
		loadingBloat = true;
		try {
			const res = await getBloatStats(connId);
			bloatStats     = res.bloat;
			bloatRestricted = res.restricted;
		} catch { bloatRestricted = true; }
		finally { loadingBloat = false; tabDataLoaded = new Set([...tabDataLoaded, 'bloat']); }
	}

	async function loadRecommendations() {
		loadingRecs = true;
		try {
			const res = await getIndexRecommendationsWithParams(connId);
			recommendations = res.recommendations;
			recsNote = res.note;
			recsLoaded = true;
		} catch { toasts.error('Could not load AI recommendations'); }
		finally { loadingRecs = false; }
	}

	async function applyRecommendation(rec: IndexRecommendation) {
		applyingRecId = rec.title;
		try {
			await applyIndexRecommendation(connId, { sql: rec.sql, label: rec.title, apply_immediately: false });
			toasts.success('Migration created', {
				action: { label: 'View', onClick: () => goto(`/connections/${connId}/migrations`) },
			});
		} catch { toasts.error('Could not apply recommendation'); }
		finally { applyingRecId = null; }
	}

	async function refreshAll() {
		refreshing = true;
		tabDataLoaded = new Set();
		await Promise.allSettled([loadOverview(), loadTableStats(), loadCache(), loadPool(), loadSlowQueries()]);
		// Reload current tab data
		if (activeTab === 'indexes') await loadIndexes();
		if (activeTab === 'locks')   await loadLocks();
		if (activeTab === 'bloat')   await loadBloat();
		lastRefreshed = new Date();
		refreshing = false;
	}

	async function refreshActiveLocks() {
		loadingLocks = true;
		tabDataLoaded = new Set([...tabDataLoaded].filter(t => t !== 'locks'));
		await loadLocks();
	}

	function openInQueryEditor(sql: string) {
		goto(`/connections/${connId}/query?sql=${encodeURIComponent(sql)}`);
	}

	// Tab switch handler
	function switchTab(tab: Tab) {
		activeTab = tab;
		if (tab === 'indexes') loadIndexes();
		if (tab === 'locks')   loadLocks();
		if (tab === 'bloat')   loadBloat();
	}

	onMount(async () => {
		await Promise.allSettled([loadOverview(), loadTableStats(), loadCache(), loadPool(), loadSlowQueries()]);
		lastRefreshed = new Date();
	});

	const conn = $derived(workspace.connection);
</script>

<svelte:head>
	<title>Monitoring — {conn?.name ?? 'Connection'} — Calyphant</title>
</svelte:head>

<div class="mon-page">
	<!-- ── Page header ── -->
	<header class="mon-header">
		<div class="mon-header-left">
			<h1 class="mon-title">Monitoring</h1>
			{#if conn}
				<span class="mon-conn">{conn.name}</span>
			{/if}
			{#if !loadingOverview && overview}
				<Badge variant={overview.monitoring_available ? 'success' : 'warning'}>
					{overview.monitoring_available ? 'Full monitoring' : 'Limited'}
				</Badge>
			{/if}
		</div>

		<div class="mon-header-right">
			{#if lastRefreshed}
				<span class="mon-last-refresh">
					{lastRefreshed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
				</span>
			{/if}
			<Button variant="secondary" size="sm" onclick={refreshAll} disabled={refreshing}>
				<svg class:animate-spin={refreshing} xmlns="http://www.w3.org/2000/svg" width="12" height="12"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="23 4 23 10 17 10"/>
					<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
				</svg>
				{refreshing ? 'Refreshing…' : 'Refresh'}
			</Button>
		</div>
	</header>

	<!-- ── Tab bar ── -->
	<div class="mon-tabs" role="tablist" aria-label="Monitoring sections">
		{#each ([
			['overview', 'Overview',  '◎'],
			['queries',  'Slow Queries', '⚡'],
			['indexes',  'Indexes',    '◈'],
			['locks',    'Locks',      '⊗'],
			['bloat',    'Bloat',      '▲'],
		] as const) as [val, label, icon] (val)}
			<button
				class="mon-tab"
				class:active={activeTab === val}
				role="tab"
				aria-selected={activeTab === val}
				onclick={() => switchTab(val)}
			>
				<span class="mon-tab-icon" aria-hidden="true">{icon}</span>
				{label}
			</button>
		{/each}
	</div>

	<!-- ── Tab content ── -->
	<div class="mon-content">

		{#if activeTab === 'overview'}
			<div class="mon-section">
				<OverviewCards {overview} loading={loadingOverview} />
			</div>

			<div class="mon-section">
				<div class="mon-section-hd">
					<h2 class="mon-section-title">Buffer Cache & Connections</h2>
				</div>
				<div class="mon-two-col">
					<CacheHitRing stats={cacheStats} loading={loadingCache} restricted={cacheRestricted} />
					<ConnectionPoolGauge stats={poolStats} loading={loadingPool} restricted={poolRestricted} />
				</div>
			</div>

			<div class="mon-section">
				<div class="mon-section-hd">
					<h2 class="mon-section-title">Table Sizes</h2>
				</div>
				<TableSizeChart
					tables={tableStats}
					loading={loadingTables}
					restricted={tableRestricted}
					maxRows={15}
				/>
			</div>

			<div class="mon-section">
				<OptimizationSuggestions
					{recommendations}
					loading={loadingRecs}
					loaded={recsLoaded}
					note={recsNote}
					onAnalyze={loadRecommendations}
					onApply={applyRecommendation}
					applyingId={applyingRecId}
				/>
			</div>

		{:else if activeTab === 'queries'}
			<div class="mon-section">
				<div class="mon-section-hd">
					<h2 class="mon-section-title">Slow Queries</h2>
					{#if !loadingSlowQ && !slowQRestricted}
						<span class="mon-section-sub">{slowQueries.length} queries tracked</span>
					{/if}
				</div>
				<SlowQueryList
					queries={slowQueries}
					loading={loadingSlowQ}
					restricted={slowQRestricted}
					onRunQuery={openInQueryEditor}
				/>
			</div>

		{:else if activeTab === 'indexes'}
			<div class="mon-section">
				<div class="mon-section-hd">
					<h2 class="mon-section-title">Index Statistics</h2>
					{#if !loadingIndexes && !indexRestricted}
						<span class="mon-section-sub">{indexStats.length} indexes</span>
					{/if}
				</div>
				<IndexUsageTable
					indexes={indexStats}
					loading={loadingIndexes}
					restricted={indexRestricted}
				/>
			</div>

		{:else if activeTab === 'locks'}
			<div class="mon-section">
				<div class="mon-section-hd">
					<h2 class="mon-section-title">Active Locks</h2>
					<Button variant="ghost" size="sm" onclick={refreshActiveLocks} disabled={loadingLocks}>
						<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2.5"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<polyline points="23 4 23 10 17 10"/>
							<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
						</svg>
						Refresh
					</Button>
				</div>
				<ActiveLocksTable
					locks={activeLocks}
					loading={loadingLocks}
					restricted={lockRestricted}
				/>
			</div>

		{:else if activeTab === 'bloat'}
			<div class="mon-section">
				<div class="mon-section-hd">
					<h2 class="mon-section-title">Table Bloat</h2>
					<span class="mon-section-hint">Run VACUUM ANALYZE to reclaim space</span>
				</div>
				<BloatTable
					bloat={bloatStats}
					loading={loadingBloat}
					restricted={bloatRestricted}
				/>
			</div>
		{/if}
	</div>
</div>

<style>
	.mon-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	/* Header */
	.mon-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 14px 24px;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
		flex-wrap: wrap;
	}

	.mon-header-left {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}

	.mon-title {
		font-size: 1.125rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--text-primary);
	}

	.mon-conn {
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
	}

	.mon-header-right {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.mon-last-refresh {
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	/* Tab bar */
	.mon-tabs {
		display: flex;
		gap: 0;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		padding: 0 24px;
		flex-shrink: 0;
		overflow-x: auto;
	}

	.mon-tab {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 10px 16px;
		background: none;
		border: none;
		border-bottom: 2px solid transparent;
		cursor: pointer;
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: color 100ms, border-color 100ms;
		margin-bottom: -1px;
		white-space: nowrap;
	}

	.mon-tab:hover { color: var(--text-primary); }
	.mon-tab.active { color: var(--brand); border-color: var(--brand); }

	.mon-tab-icon {
		font-family: var(--font-mono);
		font-size: 0.875rem;
		color: inherit;
	}

	/* Content */
	.mon-content {
		flex: 1;
		overflow-y: auto;
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 28px;
		max-width: 1100px;
		width: 100%;
		margin: 0 auto;
	}

	.mon-section {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.mon-section-hd {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}

	.mon-section-title {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
	}

	.mon-section-sub {
		font-size: 0.75rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.mon-section-hint {
		font-size: 0.75rem;
		color: var(--text-muted);
		font-style: italic;
	}

	.mon-two-col {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}

	@media (max-width: 768px) {
		.mon-content { padding: 16px; }
		.mon-two-col { grid-template-columns: 1fr; }
	}
</style>
