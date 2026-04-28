<!-- src/lib/components/monitoring/SlowQueryList.svelte -->
<script lang="ts">
	import type { SlowQuery } from '$lib/api/monitoring';
	import { formatDurationMs } from '$lib/utils/format';
	import { copyToClipboard } from '$lib/utils/clipboard';
	import { toasts } from '$lib/stores/toasts.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';

	interface Props {
		queries: SlowQuery[];
		loading?: boolean;
		restricted?: boolean;
		onRunQuery?: (sql: string) => void;
	}

	let { queries, loading = false, restricted = false, onRunQuery }: Props = $props();

	let expandedIdx = $state<number | null>(null);

	function toggleExpand(i: number) {
		expandedIdx = expandedIdx === i ? null : i;
	}

	async function copyQuery(sql: string) {
		await copyToClipboard(sql);
		toasts.success('Query copied');
	}

	function truncate(sql: string, max = 120): string {
		const clean = sql.replace(/\s+/g, ' ').trim();
		return clean.length > max ? clean.slice(0, max) + '…' : clean;
	}

	function avgColor(ms: number): string {
		if (ms < 50)   return 'var(--success)';
		if (ms < 200)  return 'var(--warning)';
		return 'var(--error)';
	}
</script>

<div class="slow-query-card">
	<div class="slow-query-header">
		<span class="slow-query-title">Slow Queries</span>
		{#if !loading && !restricted}
			<span class="slow-query-count">{queries.length} queries</span>
		{/if}
	</div>

	{#if loading}
		<div class="slow-query-list">
			{#each Array(4) as _, i (i)}
				<div class="sq-skeleton">
					<Skeleton width="100%" height="13px" />
					<div class="sq-sk-row">
						<Skeleton width="60px" height="11px" />
						<Skeleton width="60px" height="11px" />
						<Skeleton width="60px" height="11px" />
					</div>
				</div>
			{/each}
		</div>
	{:else if restricted}
		<div class="sq-restricted">
			<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="1.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
				<path d="M7 11V7a5 5 0 0 1 10 0v4"/>
			</svg>
			<div>
				<p>Requires <code>pg_stat_statements</code> extension</p>
				<a href="extensions" class="sq-ext-link">Enable in Extensions →</a>
			</div>
		</div>
	{:else if queries.length === 0}
		<div class="sq-empty">No slow queries detected</div>
	{:else}
		<div class="slow-query-list">
			{#each queries as q, i (q.query)}
				<div class="sq-item" class:expanded={expandedIdx === i}>
					<!-- Summary row -->
					<button
						class="sq-summary"
						onclick={() => toggleExpand(i)}
						aria-expanded={expandedIdx === i}
					>
						<span class="sq-sql">{truncate(q.query)}</span>
						<div class="sq-meta">
							<span class="sq-stat" style="color: {avgColor(q.avg_ms)}">
								avg {formatDurationMs(q.avg_ms)}
							</span>
							<span class="sq-stat muted">{q.calls.toLocaleString()} calls</span>
							<span class="sq-stat muted">
								{Math.round(q.cache_hit_pct)}% cache
							</span>
						</div>
					</button>

					<!-- Expanded detail -->
					{#if expandedIdx === i}
						<div class="sq-detail">
							<pre class="sq-code">{q.query}</pre>
							<div class="sq-stats-grid">
								<div class="sq-stat-item">
									<span class="sq-stat-label">Avg time</span>
									<span class="sq-stat-val" style="color: {avgColor(q.avg_ms)}">{formatDurationMs(q.avg_ms)}</span>
								</div>
								<div class="sq-stat-item">
									<span class="sq-stat-label">Total time</span>
									<span class="sq-stat-val">{formatDurationMs(q.total_ms)}</span>
								</div>
								<div class="sq-stat-item">
									<span class="sq-stat-label">Min / Max</span>
									<span class="sq-stat-val">{formatDurationMs(q.min_ms)} / {formatDurationMs(q.max_ms)}</span>
								</div>
								<div class="sq-stat-item">
									<span class="sq-stat-label">Calls</span>
									<span class="sq-stat-val">{q.calls.toLocaleString()}</span>
								</div>
								<div class="sq-stat-item">
									<span class="sq-stat-label">Rows returned</span>
									<span class="sq-stat-val">{q.rows.toLocaleString()}</span>
								</div>
								<div class="sq-stat-item">
									<span class="sq-stat-label">Cache hit</span>
									<span class="sq-stat-val">{Math.round(q.cache_hit_pct)}%</span>
								</div>
							</div>
							<div class="sq-actions">
								<button class="sq-action-btn" onclick={() => copyQuery(q.query)}>
									<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
										fill="none" stroke="currentColor" stroke-width="2"
										stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
										<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
										<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
									</svg>
									Copy SQL
								</button>
								{#if onRunQuery}
									<button class="sq-action-btn primary" onclick={() => onRunQuery(q.query)}>
										<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
											fill="none" stroke="currentColor" stroke-width="2.5"
											stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
											<polyline points="5 3 19 12 5 21 5 3"/>
										</svg>
										Open in Query Editor
									</button>
								{/if}
							</div>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.slow-query-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 16px;
		box-shadow: var(--shadow-sm);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.slow-query-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.slow-query-title {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.slow-query-count {
		font-size: 0.625rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.slow-query-list {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.sq-item {
		border-radius: var(--radius-md);
		overflow: hidden;
		border: 1px solid transparent;
		transition: border-color 120ms ease;
	}

	.sq-item.expanded {
		border-color: var(--border);
	}

	.sq-summary {
		width: 100%;
		background: none;
		border: none;
		padding: 8px 10px;
		text-align: left;
		cursor: pointer;
		border-radius: var(--radius-md);
		transition: background 100ms ease;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.sq-summary:hover { background: var(--surface-subtle); }
	.sq-item.expanded .sq-summary { background: var(--surface-subtle); border-radius: var(--radius-md) var(--radius-md) 0 0; }

	.sq-sql {
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-primary);
		line-height: 1.4;
		word-break: break-all;
	}

	.sq-meta {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.sq-stat {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		font-weight: 500;
	}

	.sq-stat.muted { color: var(--text-muted); }

	.sq-detail {
		padding: 12px 10px;
		border-top: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 12px;
		background: var(--surface-subtle);
	}

	.sq-code {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-primary);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 10px 12px;
		overflow-x: auto;
		white-space: pre-wrap;
		word-break: break-all;
		margin: 0;
		line-height: 1.6;
	}

	.sq-stats-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 8px;
	}

	.sq-stat-item {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.sq-stat-label {
		font-size: 0.5625rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.sq-stat-val {
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-primary);
		font-weight: 500;
	}

	.sq-actions {
		display: flex;
		gap: 8px;
	}

	.sq-action-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		font-size: 0.6875rem;
		font-weight: 500;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text-secondary);
		transition: background 100ms ease, color 100ms ease;
	}

	.sq-action-btn:hover { background: var(--surface-subtle); color: var(--text-primary); }
	.sq-action-btn.primary { background: var(--brand-subtle); color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); }
	.sq-action-btn.primary:hover { background: var(--brand); color: white; }

	.sq-restricted {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 12px;
		background: var(--surface-subtle);
		border-radius: var(--radius-md);
		color: var(--text-muted);
		font-size: 0.75rem;
	}

	.sq-restricted p { margin: 0 0 4px; color: var(--text-secondary); }
	.sq-restricted code { font-size: 0.6875rem; }
	.sq-ext-link { color: var(--brand); font-size: 0.6875rem; text-decoration: none; }
	.sq-ext-link:hover { text-decoration: underline; }

	.sq-empty {
		font-size: 0.75rem;
		color: var(--text-muted);
		padding: 16px 0;
		text-align: center;
		opacity: 0.6;
	}

	.sq-skeleton {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 0;
		border-bottom: 1px solid var(--border);
	}

	.sq-sk-row {
		display: flex;
		gap: 12px;
	}
</style>
