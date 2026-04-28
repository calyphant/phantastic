<!-- src/lib/components/monitoring/OverviewCards.svelte -->
<script lang="ts">
	import type { MonitoringOverview } from '$lib/api/monitoring';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		overview: MonitoringOverview | null;
		loading?: boolean;
	}

	let { overview, loading = false }: Props = $props();

	const cacheHitPct = $derived(
		overview?.cache_hit_ratio != null
			? Math.round(overview.cache_hit_ratio * 100)
			: null
	);

	const connUsagePct = $derived(
		overview?.active_connections != null && overview?.max_connections != null
			? Math.round((overview.active_connections / overview.max_connections) * 100)
			: null
	);

	function cacheColor(pct: number | null): string {
		if (pct == null) return 'var(--text-muted)';
		if (pct >= 95) return 'var(--success)';
		if (pct >= 85) return 'var(--warning)';
		return 'var(--error)';
	}

	function connColor(pct: number | null): string {
		if (pct == null) return 'var(--text-muted)';
		if (pct < 60) return 'var(--success)';
		if (pct < 80) return 'var(--warning)';
		return 'var(--error)';
	}
</script>

<div class="overview-cards">
	<!-- DB Size -->
	<div class="ov-card">
		<div class="ov-card-label">
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<ellipse cx="12" cy="5" rx="9" ry="3"/>
				<path d="M3 5v14a9 3 0 0 0 18 0V5"/>
				<path d="M3 12a9 3 0 0 0 18 0"/>
			</svg>
			Total Size
		</div>
		{#if loading}
			<Skeleton width="80px" height="28px" />
		{:else}
			<div class="ov-card-value">{overview?.total_size ?? '—'}</div>
		{/if}
		{#if !loading && overview?.database_name}
			<div class="ov-card-sub">{overview.database_name}</div>
		{/if}
	</div>

	<!-- Tables -->
	<div class="ov-card">
		<div class="ov-card-label">
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M3 3h18v18H3z"/><path d="M3 9h18M3 15h18M9 3v18"/>
			</svg>
			Tables
		</div>
		{#if loading}
			<Skeleton width="50px" height="28px" />
		{:else}
			<div class="ov-card-value">{overview?.tables ?? '—'}</div>
		{/if}
		{#if !loading && overview?.indexes != null}
			<div class="ov-card-sub">{overview.indexes} indexes</div>
		{/if}
	</div>

	<!-- Active Connections -->
	<div class="ov-card">
		<div class="ov-card-label">
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
				<circle cx="9" cy="7" r="4"/>
				<path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
				<path d="M16 3.13a4 4 0 0 1 0 7.75"/>
			</svg>
			Connections
		</div>
		{#if loading}
			<Skeleton width="80px" height="28px" />
		{:else}
			<div class="ov-card-value" style="color: {connColor(connUsagePct)}">
				{overview?.active_connections ?? '—'}
				{#if overview?.max_connections}
					<span class="ov-card-value-sub">/ {overview.max_connections}</span>
				{/if}
			</div>
		{/if}
		{#if !loading && connUsagePct != null}
			<div class="ov-card-bar">
				<div class="ov-bar-track">
					<div
						class="ov-bar-fill"
						style="width: {connUsagePct}%; background: {connColor(connUsagePct)};"
					></div>
				</div>
				<span class="ov-bar-label">{connUsagePct}%</span>
			</div>
		{/if}
	</div>

	<!-- Cache Hit Ratio -->
	<div class="ov-card">
		<div class="ov-card-label">
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
			</svg>
			Cache Hit
		</div>
		{#if loading}
			<Skeleton width="70px" height="28px" />
		{:else if overview?.cache_hit_ratio == null}
			<div class="ov-card-value ov-restricted">—</div>
			<div class="ov-card-sub restricted">Restricted</div>
		{:else}
			<div class="ov-card-value" style="color: {cacheColor(cacheHitPct)}">
				{cacheHitPct}%
			</div>
		{/if}
		{#if !loading && cacheHitPct != null}
			<div class="ov-card-bar">
				<div class="ov-bar-track">
					<div
						class="ov-bar-fill"
						style="width: {cacheHitPct}%; background: {cacheColor(cacheHitPct)};"
					></div>
				</div>
			</div>
		{/if}
	</div>

	<!-- PG Version -->
	<div class="ov-card">
		<div class="ov-card-label">
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<circle cx="12" cy="12" r="10"/>
				<line x1="12" y1="8" x2="12" y2="12"/>
				<line x1="12" y1="16" x2="12.01" y2="16"/>
			</svg>
			PostgreSQL
		</div>
		{#if loading}
			<Skeleton width="100px" height="28px" />
		{:else}
			<div class="ov-card-value ov-mono">{overview?.pg_version?.split(' ')[0] ?? '—'}</div>
		{/if}
		{#if !loading && overview?.monitoring_available != null}
			<div class="ov-card-sub">
				{#if overview.monitoring_available}
					<Badge variant="success">Monitoring active</Badge>
				{:else}
					<Badge variant="warning">Limited monitoring</Badge>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.overview-cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 12px;
	}

	.ov-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		box-shadow: var(--shadow-sm);
	}

	.ov-card-label {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.ov-card-value {
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--text-primary);
		line-height: 1.1;
		letter-spacing: -0.02em;
		display: flex;
		align-items: baseline;
		gap: 4px;
	}

	.ov-card-value-sub {
		font-size: 0.875rem;
		font-weight: 400;
		color: var(--text-muted);
	}

	.ov-mono {
		font-family: var(--font-mono);
		font-size: 1.125rem;
	}

	.ov-card-sub {
		font-size: 0.6875rem;
		color: var(--text-muted);
		display: flex;
		align-items: center;
		gap: 4px;
	}

	.ov-card-sub.restricted {
		color: var(--warning);
	}

	.ov-card-bar {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 2px;
	}

	.ov-bar-track {
		flex: 1;
		height: 4px;
		background: var(--surface-subtle);
		border-radius: 999px;
		overflow: hidden;
	}

	.ov-bar-fill {
		height: 100%;
		border-radius: 999px;
		transition: width 600ms var(--ease-out);
	}

	.ov-bar-label {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
		flex-shrink: 0;
		min-width: 28px;
		text-align: right;
	}
</style>
