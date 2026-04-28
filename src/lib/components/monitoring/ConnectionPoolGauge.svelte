<!-- src/lib/components/monitoring/ConnectionPoolGauge.svelte -->
<script lang="ts">
	import type { ConnectionPoolStats } from '$lib/api/monitoring';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';

	interface Props {
		stats: ConnectionPoolStats | null;
		loading?: boolean;
		restricted?: boolean;
	}

	let { stats, loading = false, restricted = false }: Props = $props();

	const usagePct = $derived(
		stats ? Math.min(100, Math.round((stats.total / stats.max_connections) * 100)) : 0
	);

	function usageColor(pct: number): string {
		if (pct < 60) return 'var(--success)';
		if (pct < 80) return 'var(--warning)';
		return 'var(--error)';
	}

	const segments = $derived(stats ? [
		{ label: 'Active',           value: stats.active,                  color: 'var(--brand)' },
		{ label: 'Idle',             value: stats.idle,                    color: 'var(--success)' },
		{ label: 'Idle in txn',      value: stats.idle_in_transaction,     color: 'var(--warning)' },
		{ label: 'Waiting on lock',  value: stats.waiting_on_lock,         color: 'var(--error)' },
	] : []);
</script>

<div class="pool-gauge-card">
	<div class="pool-header">
		<span class="pool-title">Connection Pool</span>
		{#if !loading && stats}
			<span class="pool-usage" style="color: {usageColor(usagePct)}">
				{usagePct}% used
			</span>
		{/if}
	</div>

	{#if loading}
		<Skeleton height="8px" radius="999px" />
		<div class="pool-legend-loading">
			{#each Array(4) as _, i (i)}
				<Skeleton width="80px" height="12px" />
			{/each}
		</div>
	{:else if restricted || !stats}
		<div class="pool-unavailable">
			<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="1.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
				<path d="M7 11V7a5 5 0 0 1 10 0v4"/>
			</svg>
			Stats unavailable
		</div>
	{:else}
		<!-- Stacked bar -->
		<div class="pool-bar" role="meter" aria-valuenow={stats.total} aria-valuemax={stats.max_connections}
			aria-label="Connection pool usage">
			{#each segments as seg (seg.label)}
				{#if seg.value > 0}
					<div
						class="pool-bar-seg"
						style="width: {(seg.value / stats.max_connections) * 100}%; background: {seg.color};"
						title="{seg.label}: {seg.value}"
					></div>
				{/if}
			{/each}
		</div>

		<div class="pool-numbers">
			<span class="pool-num-big">{stats.total}</span>
			<span class="pool-num-sep">/</span>
			<span class="pool-num-max">{stats.max_connections}</span>
			<span class="pool-num-label">connections</span>
		</div>

		<!-- Legend -->
		<div class="pool-legend">
			{#each segments as seg (seg.label)}
				<div class="legend-item">
					<span class="legend-dot" style="background: {seg.color};"></span>
					<span class="legend-label">{seg.label}</span>
					<span class="legend-val">{seg.value}</span>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.pool-gauge-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 16px;
		box-shadow: var(--shadow-sm);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.pool-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.pool-title {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.pool-usage {
		font-size: 0.6875rem;
		font-weight: 600;
		font-family: var(--font-mono);
	}

	.pool-bar {
		height: 8px;
		border-radius: 999px;
		background: var(--surface-subtle);
		overflow: hidden;
		display: flex;
	}

	.pool-bar-seg {
		height: 100%;
		transition: width 600ms var(--ease-out);
	}

	.pool-numbers {
		display: flex;
		align-items: baseline;
		gap: 4px;
	}

	.pool-num-big {
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--text-primary);
		line-height: 1;
		font-family: var(--font-mono);
	}

	.pool-num-sep {
		font-size: 1rem;
		color: var(--text-muted);
	}

	.pool-num-max {
		font-size: 0.875rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.pool-num-label {
		font-size: 0.6875rem;
		color: var(--text-muted);
		margin-left: 2px;
	}

	.pool-legend {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}

	.legend-item {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.6875rem;
	}

	.legend-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		flex-shrink: 0;
	}

	.legend-label {
		flex: 1;
		color: var(--text-secondary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.legend-val {
		font-family: var(--font-mono);
		color: var(--text-primary);
		font-weight: 500;
	}

	.pool-unavailable {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 12px 0;
		color: var(--text-muted);
		font-size: 0.75rem;
		opacity: 0.6;
	}

	.pool-legend-loading {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}
</style>
