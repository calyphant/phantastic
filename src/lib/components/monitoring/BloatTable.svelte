<!-- src/lib/components/monitoring/BloatTable.svelte -->
<script lang="ts">
	import type { BloatEntry } from '$lib/api/monitoring';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';

	interface Props {
		bloat: BloatEntry[];
		loading?: boolean;
		restricted?: boolean;
		maxRows?: number;
	}

	let { bloat, loading = false, restricted = false, maxRows = 10 }: Props = $props();

	let showAll = $state(false);

	const sorted = $derived(
		[...bloat].sort((a, b) => b.bloat_ratio_pct - a.bloat_ratio_pct)
	);

	const displayed = $derived(showAll ? sorted : sorted.slice(0, maxRows));

	function bloatColor(pct: number): string {
		if (pct >= 50) return 'var(--error)';
		if (pct >= 30) return 'var(--warning)';
		if (pct >= 10) return 'var(--info)';
		return 'var(--success)';
	}

	function barWidth(pct: number): number {
		return Math.max(2, Math.min(100, pct));
	}
</script>

<div class="bloat-card">
	<div class="bloat-header">
		<span class="bloat-title">Table Bloat</span>
		{#if !loading && !restricted && sorted.length > 0}
			<span class="bloat-hint">Estimate — consider VACUUM ANALYZE</span>
		{/if}
	</div>

	{#if loading}
		<div class="bloat-rows">
			{#each Array(5) as _, i (i)}
				<div class="bloat-row-sk">
					<Skeleton width="100px" height="11px" />
					<Skeleton height="6px" />
					<Skeleton width="60px" height="11px" />
				</div>
			{/each}
		</div>

	{:else if restricted}
		<div class="bloat-unavailable">
			<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="1.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
				<path d="M7 11V7a5 5 0 0 1 10 0v4"/>
			</svg>
			Stats restricted
		</div>

	{:else if displayed.length === 0}
		<div class="bloat-unavailable">No bloat data available</div>

	{:else}
		<div class="bloat-rows">
			{#each displayed as entry (`${entry.schemaname}.${entry.tablename}`)}
				<div class="bloat-row" title="{entry.tablename}: {entry.bloat_ratio_pct.toFixed(1)}% bloat">
					<div class="bloat-name">
						{#if entry.schemaname !== 'public'}
							<span class="bloat-schema">{entry.schemaname}.</span>
						{/if}
						{entry.tablename}
					</div>
					<div class="bloat-bar-wrap">
						<div
							class="bloat-bar"
							style="width: {barWidth(entry.bloat_ratio_pct)}%; background: {bloatColor(entry.bloat_ratio_pct)};"
						></div>
					</div>
					<div class="bloat-stats">
						<span class="bloat-pct" style="color: {bloatColor(entry.bloat_ratio_pct)};">
							{entry.bloat_ratio_pct.toFixed(1)}%
						</span>
						<span class="bloat-size">{entry.bloat_size}</span>
					</div>
				</div>
			{/each}
		</div>

		{#if sorted.length > maxRows && !showAll}
			<button class="bloat-show-more" onclick={() => (showAll = true)}>
				Show {sorted.length - maxRows} more →
			</button>
		{/if}
	{/if}
</div>

<style>
	.bloat-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 16px;
		box-shadow: var(--shadow-sm);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.bloat-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.bloat-title {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.bloat-hint {
		font-size: 0.5625rem;
		color: var(--text-muted);
		font-style: italic;
	}

	.bloat-rows {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.bloat-row {
		display: grid;
		grid-template-columns: 130px 1fr 90px;
		align-items: center;
		gap: 8px;
	}

	.bloat-row-sk {
		display: grid;
		grid-template-columns: 100px 1fr 60px;
		align-items: center;
		gap: 8px;
	}

	.bloat-name {
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bloat-schema {
		color: var(--text-muted);
	}

	.bloat-bar-wrap {
		height: 6px;
		background: var(--surface-subtle);
		border-radius: 999px;
		overflow: hidden;
	}

	.bloat-bar {
		height: 100%;
		border-radius: 999px;
		transition: width 600ms var(--ease-out);
		opacity: 0.85;
	}

	.bloat-stats {
		display: flex;
		align-items: center;
		gap: 5px;
		justify-content: flex-end;
	}

	.bloat-pct {
		font-size: 0.6875rem;
		font-family: var(--font-mono);
		font-weight: 600;
	}

	.bloat-size {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
	}

	.bloat-unavailable {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 12px 0;
		font-size: 0.75rem;
		color: var(--text-muted);
		opacity: 0.6;
	}

	.bloat-show-more {
		background: none;
		border: none;
		border-top: 1px solid var(--border);
		padding: 8px;
		width: 100%;
		cursor: pointer;
		font-size: 0.75rem;
		color: var(--brand);
		transition: background 80ms;
	}
	.bloat-show-more:hover { background: var(--surface-subtle); }
</style>
