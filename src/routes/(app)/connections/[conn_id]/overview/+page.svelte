<!-- src/routes/(app)/connections/[conn_id]/overview/+page.svelte -->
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
		getIndexRecommendationsWithParams,
		applyIndexRecommendation,
		type MonitoringOverview,
		type TableSizeStat,
		type CacheStats,
		type ConnectionPoolStats,
		type SlowQuery,
		type IndexRecommendation,
		type MonitoringResult
	} from '$lib/api/monitoring';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	import OverviewCards from '$lib/components/monitoring/OverviewCards.svelte';
	import CacheHitRing from '$lib/components/monitoring/CacheHitRing.svelte';
	import ConnectionPoolGauge from '$lib/components/monitoring/ConnectionPoolGauge.svelte';
	import TableSizeChart from '$lib/components/monitoring/TableSizeChart.svelte';
	import SlowQueryList from '$lib/components/monitoring/SlowQueryList.svelte';
	import RecommendationCard from '$lib/components/monitoring/RecommendationCard.svelte';
	import ConnectionStatus from '$lib/components/connection/ConnectionStatus.svelte';
	import SleepingDbBanner from '$lib/components/connection/SleepingDbBanner.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';

	const connId = $derived($page.params.conn_id as string);

	// ── State ────────────────────────────────────────────────────────
	let overview         = $state<MonitoringOverview | null>(null);
	let tableStats       = $state<TableSizeStat[]>([]);
	let cacheStats       = $state<CacheStats | null>(null);
	let poolStats        = $state<ConnectionPoolStats | null>(null);
	let slowQueries      = $state<SlowQuery[]>([]);
	let recommendations  = $state<IndexRecommendation[]>([]);

	let loadingOverview      = $state(true);
	let loadingTables        = $state(true);
	let loadingCache         = $state(true);
	let loadingPool          = $state(true);
	let loadingSlowQueries   = $state(true);
	let loadingRecs          = $state(false);

	let cacheRestricted     = $state(false);
	let poolRestricted      = $state(false);
	let slowQRestricted     = $state(false);
	let tableStatRestricted = $state(false);

	let recsLoaded    = $state(false);
	let applyingRecId = $state<string | null>(null);

	let lastRefreshed = $state<Date | null>(null);
	let refreshing    = $state(false);

	// ── Load functions ───────────────────────────────────────────────
	async function loadOverview() {
		loadingOverview = true;
		try {
			overview = await getMonitoringOverview(connId);
		} catch {
			toasts.error('Could not load overview stats');
		} finally {
			loadingOverview = false;
		}
	}

	async function loadTableStats() {
		loadingTables = true;
		try {
			const res = await getTableStats(connId);
			tableStats = res.tables;
			tableStatRestricted = res.restricted;
		} catch {
			tableStats = [];
		} finally {
			loadingTables = false;
		}
	}

	async function loadCache() {
		loadingCache = true;
		try {
			cacheStats = await getCacheStats(connId);
			cacheRestricted = false;
		} catch {
			cacheRestricted = true;
			cacheStats = null;
		} finally {
			loadingCache = false;
		}
	}

	async function loadPool() {
		loadingPool = true;
		try {
			const res = await getConnectionPoolStats(connId);
			// Handle MonitoringResult wrapper
			if ('restricted' in res && res.restricted) {
				poolRestricted = true;
				poolStats = null;
			} else if ('data' in res) {
				poolStats = (res as MonitoringResult<ConnectionPoolStats>).data;
				poolRestricted = (res as MonitoringResult<ConnectionPoolStats>).restricted;
			} else {
				poolStats = res as ConnectionPoolStats;
				poolRestricted = false;
			}
		} catch {
			poolRestricted = true;
		} finally {
			loadingPool = false;
		}
	}

	async function loadSlowQueries() {
		loadingSlowQueries = true;
		try {
			const res = await getSlowQueries(connId, { limit: 10 });
			slowQueries = res.queries;
			slowQRestricted = res.restricted;
		} catch {
			slowQRestricted = true;
		} finally {
			loadingSlowQueries = false;
		}
	}

	async function loadRecommendations() {
		loadingRecs = true;
		try {
			const res = await getIndexRecommendationsWithParams(connId);
			recommendations = res.recommendations;
			recsLoaded = true;
		} catch {
			toasts.error('Could not load AI recommendations');
		} finally {
			loadingRecs = false;
		}
	}

	async function refreshAll() {
		refreshing = true;
		await Promise.allSettled([
			loadOverview(),
			loadTableStats(),
			loadCache(),
			loadPool(),
			loadSlowQueries(),
		]);
		lastRefreshed = new Date();
		refreshing = false;
	}

	async function applyRecommendation(rec: IndexRecommendation) {
		applyingRecId = rec.title;
		try {
			await applyIndexRecommendation(connId, {
				sql: rec.sql,
				label: rec.title,
				apply_immediately: false,
			});
			toasts.success('Migration created', {
				description: 'Go to Migrations to apply it.',
				action: {
					label: 'View migrations',
					onClick: () => goto(`/connections/${connId}/migrations`),
				},
			});
		} catch {
			toasts.error('Could not apply recommendation');
		} finally {
			applyingRecId = null;
		}
	}

	function openInQueryEditor(sql: string) {
		goto(`/connections/${connId}/query?sql=${encodeURIComponent(sql)}`);
	}

	onMount(async () => {
		await refreshAll();
	});

	const conn = $derived(workspace.connection);
	const isSleeping = $derived(
		conn?.status === 'inactive' && conn?.cloud_provider !== 'local'
	);
</script>

<svelte:head>
	<title>Overview — {conn?.name ?? 'Connection'} — Calyphant</title>
</svelte:head>

<div class="overview-page">
	<header class="ov-page-header">
		<div class="ov-header-left">
			<div class="ov-header-title-row">
				<h1 class="ov-page-title">
					{conn?.name ?? 'Overview'}
				</h1>
				{#if conn}
					<ConnectionStatus status={conn.status} size="sm" />
				{/if}
			</div>
			{#if conn}
				<span class="ov-page-sub">
					{conn.host}:{conn.port}/{conn.database}
					· PG {conn.pg_version?.split(' ')[0] ?? '—'}
					· {conn.cloud_provider}
				</span>
			{/if}
		</div>

		<div class="ov-header-right">
			{#if lastRefreshed}
				<span class="ov-last-refresh">
					Refreshed {lastRefreshed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
				</span>
			{/if}
			<button
				class="btn btn-secondary"
				onclick={refreshAll}
				disabled={refreshing}
				aria-label="Refresh all metrics"
			>
				<svg class:animate-spin={refreshing} xmlns="http://www.w3.org/2000/svg" width="13" height="13"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="23 4 23 10 17 10"/>
					<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
				</svg>
				{refreshing ? 'Refreshing…' : 'Refresh'}
			</button>

			<a href="/connections/{connId}/monitoring" class="btn btn-ghost">
				Full Monitoring →
			</a>
		</div>
	</header>

	{#if isSleeping}
		<SleepingDbBanner connectionId={connId} onawake={refreshAll} />
	{/if}

	{#if !loadingOverview && overview?.restricted_features?.length}
		<div class="ov-restriction-banner">
			<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
				<line x1="12" y1="9" x2="12" y2="13"/>
				<line x1="12" y1="17" x2="12.01" y2="17"/>
			</svg>
			<span>
				Some metrics are restricted. The database role
				<code>{overview?.restriction_message ?? 'lacks required privileges'}</code>.
			</span>
		</div>
	{/if}

	<section class="ov-section">
		<OverviewCards {overview} loading={loadingOverview} />
	</section>

	<section class="ov-section">
		<div class="ov-section-header">
			<h2 class="ov-section-title">Performance</h2>
		</div>
		<div class="ov-two-col">
			<CacheHitRing stats={cacheStats} loading={loadingCache} restricted={cacheRestricted} />
			<ConnectionPoolGauge stats={poolStats} loading={loadingPool} restricted={poolRestricted} />
		</div>
	</section>

	<section class="ov-section">
		<div class="ov-section-header">
			<h2 class="ov-section-title">Storage</h2>
			<a href="/connections/{connId}/monitoring" class="ov-section-more">View all →</a>
		</div>
		<TableSizeChart
			tables={tableStats}
			loading={loadingTables}
			restricted={tableStatRestricted}
			maxRows={8}
		/>
	</section>

	<section class="ov-section">
		<div class="ov-section-header">
			<h2 class="ov-section-title">Slow Queries</h2>
			{#if !loadingSlowQueries && !slowQRestricted && slowQueries.length > 0}
				<a href="/connections/{connId}/monitoring" class="ov-section-more">View all →</a>
			{/if}
		</div>
		<SlowQueryList
			queries={slowQueries.slice(0, 5)}
			loading={loadingSlowQueries}
			restricted={slowQRestricted}
			onRunQuery={openInQueryEditor}
		/>
	</section>

	<section class="ov-section">
		<div class="ov-section-header">
			<h2 class="ov-section-title">
				<span class="ov-ai-icon" aria-hidden="true">✦</span>
				AI Index Recommendations
			</h2>
			{#if !recsLoaded}
				<button
					class="btn btn-ghost btn-sm"
					onclick={loadRecommendations}
					disabled={loadingRecs}
				>
					{#if loadingRecs}
						<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
							viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
						</svg>
						Analyzing…
					{:else}
						Analyze now
					{/if}
				</button>
			{:else}
				<Badge variant="pulse">{recommendations.length} suggestions</Badge>
			{/if}
		</div>

		{#if loadingRecs}
			<div class="ov-recs-loading">
				{#each Array(2) as _, i (i)}
					<div class="rec-skeleton">
						<div class="rec-sk-row">
							<Skeleton width="60px" height="18px" radius="999px" />
							<Skeleton width="80px" height="12px" />
						</div>
						<Skeleton width="70%" height="13px" />
						<Skeleton width="100%" height="13px" />
						<Skeleton height="48px" radius="var(--radius-md)" />
					</div>
				{/each}
			</div>
		{:else if recsLoaded && recommendations.length === 0}
			<div class="ov-recs-empty">
				<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="1.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="20 6 9 17 4 12"/>
				</svg>
				No index recommendations — your schema looks well optimized.
			</div>
		{:else if recsLoaded}
			<div class="ov-recs-list">
				{#each recommendations as rec (rec.title)}
					<RecommendationCard
						recommendation={rec}
						onApply={applyRecommendation}
						applying={applyingRecId === rec.title}
					/>
				{/each}
			</div>
		{:else}
			<div class="ov-recs-prompt">
				<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="1.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M9.663 17h4.673M12 3v1m6.364 1.636-.707.707M21 12h-1M4 12H3m3.343-5.657-.707-.707m2.828 9.9a5 5 0 1 1 7.072 0l-.548.547A3.374 3.374 0 0 0 14 18.469V19a2 2 0 1 1-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"/>
				</svg>
				<div>
					<p>Get AI-powered index recommendations based on your slow queries and schema.</p>
					<p class="ov-recs-note">Uses your daily AI quota.</p>
				</div>
			</div>
		{/if}
	</section>

	<section class="ov-section ov-quick-links">
		{#each [
			{ href: 'tables',     label: 'Browse Tables',    icon: '▦',  desc: 'Spreadsheet editor' },
			{ href: 'query',      label: 'Query Editor',     icon: '›_',  desc: 'Run SQL queries' },
			{ href: 'schema',     label: 'Schema Editor',    icon: '⊠',  desc: 'Visual DDL editor' },
			{ href: 'migrations', label: 'Migrations',       icon: '⇄',  desc: 'Manage changes' },
			{ href: 'backups',    label: 'Backups',          icon: '⊡',  desc: 'Create & restore' },
			{ href: 'extensions', label: 'Extensions',       icon: '⬡',  desc: 'Manage extensions' },
		] as link (link.href)}
			<a href="/connections/{connId}/{link.href}" class="ov-quick-link">
				<span class="oq-icon" aria-hidden="true">{link.icon}</span>
				<span class="oq-label">{link.label}</span>
				<span class="oq-desc">{link.desc}</span>
			</a>
		{/each}
	</section>
</div>

<style>
	.overview-page {
		padding: 28px 32px;
		max-width: 1100px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 28px;
	}

	/* ── Header ── */
	.ov-page-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}

	.ov-header-left {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.ov-header-title-row {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.ov-page-title {
		font-size: 1.375rem;
		font-weight: 700;
		letter-spacing: -0.025em;
		margin: 0;
		color: var(--text-primary);
	}

	.ov-page-sub {
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
	}

	.ov-header-right {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-shrink: 0;
	}

	.ov-last-refresh {
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	/* ── Restriction banner ── */
	.ov-restriction-banner {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		padding: 10px 14px;
		background: var(--warning-subtle);
		border: 1px solid color-mix(in srgb, var(--warning) 30%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.75rem;
		color: var(--warning);
		line-height: 1.5;
	}

	.ov-restriction-banner code {
		font-size: 0.6875rem;
		background: none;
		border: none;
		padding: 0;
		color: inherit;
		font-weight: 500;
	}

	/* ── Sections ── */
	.ov-section {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.ov-section-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.ov-section-title {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
		display: flex;
		align-items: center;
		gap: 7px;
	}

	.ov-ai-icon {
		color: var(--pulse);
		font-size: 0.875rem;
	}

	.ov-section-more {
		font-size: 0.75rem;
		color: var(--brand);
		text-decoration: none;
	}
	.ov-section-more:hover { text-decoration: underline;
	}

	.ov-two-col {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}

	/* ── Recommendations ── */
	.ov-recs-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.ov-recs-loading {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.rec-skeleton {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.rec-sk-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.ov-recs-empty {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 16px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		font-size: 0.8125rem;
		color: var(--success);
	}

	.ov-recs-prompt {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 16px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-left: 3px solid var(--pulse);
		border-radius: var(--radius-md);
		color: var(--text-muted);
	}

	.ov-recs-prompt p {
		font-size: 0.8125rem;
		margin: 0;
		line-height: 1.5;
	}

	.ov-recs-note {
		font-size: 0.6875rem !important;
		margin-top: 4px !important;
		color: var(--text-muted);
	}

	/* ── Quick links ── */
	.ov-quick-links {
		display: grid !important;
		grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
		gap: 10px;
	}

	.ov-quick-link {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		padding: 14px 16px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		text-decoration: none;
		transition: border-color 120ms ease, box-shadow 120ms ease, transform 120ms ease;
		box-shadow: var(--shadow-sm);
	}

	.ov-quick-link:hover {
		border-color: var(--brand);
		box-shadow: var(--shadow-md);
		transform: translateY(-1px);
		text-decoration: none;
	}

	.oq-icon {
		font-size: 1.125rem;
		color: var(--brand);
		font-family: var(--font-mono);
	}

	.oq-label {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.oq-desc {
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	/* ── Responsive ── */
	@media (max-width: 768px) {
		.overview-page { padding: 20px 16px; }
		.ov-two-col { grid-template-columns: 1fr;
		}
		.ov-quick-links { grid-template-columns: 1fr 1fr !important; }
		.ov-page-header { flex-direction: column; }
		.ov-header-right { width: 100%; justify-content: flex-end; }
	}
</style>