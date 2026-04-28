<!-- src/lib/components/monitoring/CacheHitRing.svelte -->
<script lang="ts">
	import type { CacheStats } from '$lib/api/monitoring';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';

	interface Props {
		stats: CacheStats | null;
		loading?: boolean;
		restricted?: boolean;
	}

	let { stats, loading = false, restricted = false }: Props = $props();

	const SIZE = 120;
	const STROKE = 10;
	const R = (SIZE - STROKE) / 2;
	const CIRCUMFERENCE = 2 * Math.PI * R;

	const tablePct  = $derived(stats ? Math.round(stats.table_cache_hit_ratio * 100) : 0);
	const indexPct  = $derived(stats ? Math.round(stats.index_cache_hit_ratio * 100) : 0);

	const tableDash  = $derived((tablePct / 100) * CIRCUMFERENCE);
	const indexDash  = $derived((indexPct / 100) * CIRCUMFERENCE);

	function rateColor(pct: number): string {
		if (pct >= 95) return 'var(--success)';
		if (pct >= 85) return 'var(--warning)';
		return 'var(--error)';
	}
</script>

<div class="cache-ring-card">
	<div class="cache-ring-header">
		<span class="cache-ring-title">Buffer Cache</span>
		{#if restricted}
			<span class="cache-ring-restricted">Restricted</span>
		{/if}
	</div>

	{#if loading}
		<div class="cache-ring-loading">
			<Skeleton width="{SIZE}px" height="{SIZE}px" radius="50%" />
		</div>
	{:else if restricted || !stats}
		<div class="cache-ring-unavailable">
			<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="1.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
				<path d="M7 11V7a5 5 0 0 1 10 0v4"/>
			</svg>
			<span>Stats restricted</span>
		</div>
	{:else}
		<div class="cache-ring-wrap">
			<!-- Outer ring: table cache -->
			<svg width={SIZE} height={SIZE} viewBox="0 0 {SIZE} {SIZE}" aria-hidden="true">
				<!-- Track -->
				<circle
					cx={SIZE/2} cy={SIZE/2} r={R}
					fill="none"
					stroke="var(--surface-subtle)"
					stroke-width={STROKE}
				/>
				<!-- Fill -->
				<circle
					cx={SIZE/2} cy={SIZE/2} r={R}
					fill="none"
					stroke={rateColor(tablePct)}
					stroke-width={STROKE}
					stroke-dasharray="{tableDash} {CIRCUMFERENCE}"
					stroke-dashoffset={CIRCUMFERENCE / 4}
					stroke-linecap="round"
					style="transition: stroke-dasharray 800ms var(--ease-out);"
				/>

				<!-- Inner ring: index cache -->
				<circle
					cx={SIZE/2} cy={SIZE/2} r={R - STROKE - 4}
					fill="none"
					stroke="var(--surface-subtle)"
					stroke-width={STROKE - 2}
				/>
				<circle
					cx={SIZE/2} cy={SIZE/2} r={R - STROKE - 4}
					fill="none"
					stroke={rateColor(indexPct)}
					stroke-width={STROKE - 2}
					stroke-dasharray="{indexDash} {CIRCUMFERENCE}"
					stroke-dashoffset={(2 * Math.PI * (R - STROKE - 4)) / 4}
					stroke-linecap="round"
					style="transition: stroke-dasharray 800ms var(--ease-out) 100ms;"
				/>

				<!-- Center label -->
				<text x={SIZE/2} y={SIZE/2 - 4} text-anchor="middle"
					font-size="18" font-weight="700" fill="var(--text-primary)"
					font-family="var(--font-sans)">
					{tablePct}%
				</text>
				<text x={SIZE/2} y={SIZE/2 + 14} text-anchor="middle"
					font-size="9" fill="var(--text-muted)"
					font-family="var(--font-sans)">
					TABLE
				</text>
			</svg>

			<!-- Legend -->
			<div class="cache-ring-legend">
				<div class="legend-row">
					<span class="legend-dot" style="background: {rateColor(tablePct)};"></span>
					<span class="legend-label">Table cache</span>
					<span class="legend-value" style="color: {rateColor(tablePct)};">{tablePct}%</span>
				</div>
				<div class="legend-row">
					<span class="legend-dot" style="background: {rateColor(indexPct)};"></span>
					<span class="legend-label">Index cache</span>
					<span class="legend-value" style="color: {rateColor(indexPct)};">{indexPct}%</span>
				</div>
				{#if stats.heap_read != null}
					<div class="legend-reads">
						<span>{(stats.heap_hit + stats.heap_read).toLocaleString()} total reads</span>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.cache-ring-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 16px;
		box-shadow: var(--shadow-sm);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.cache-ring-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.cache-ring-title {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.cache-ring-restricted {
		font-size: 0.625rem;
		font-weight: 600;
		color: var(--warning);
		background: var(--warning-subtle);
		border: 1px solid color-mix(in srgb, var(--warning) 25%, transparent);
		padding: 2px 6px;
		border-radius: 999px;
	}

	.cache-ring-wrap {
		display: flex;
		align-items: center;
		gap: 16px;
	}

	.cache-ring-loading {
		display: flex;
		justify-content: center;
	}

	.cache-ring-unavailable {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		padding: 16px;
		color: var(--text-muted);
		font-size: 0.75rem;
		opacity: 0.6;
	}

	.cache-ring-legend {
		display: flex;
		flex-direction: column;
		gap: 8px;
		flex: 1;
	}

	.legend-row {
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: 0.75rem;
	}

	.legend-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		flex-shrink: 0;
	}

	.legend-label {
		flex: 1;
		color: var(--text-secondary);
	}

	.legend-value {
		font-weight: 600;
		font-family: var(--font-mono);
		font-size: 0.75rem;
	}

	.legend-reads {
		font-size: 0.625rem;
		color: var(--text-muted);
		margin-top: 4px;
		padding-top: 8px;
		border-top: 1px solid var(--border);
	}
</style>
