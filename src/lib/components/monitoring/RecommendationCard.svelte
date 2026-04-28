<!-- src/lib/components/monitoring/RecommendationCard.svelte -->
<script lang="ts">
	import type { IndexRecommendation } from '$lib/api/monitoring';
	import { copyToClipboard } from '$lib/utils/clipboard';
	import { toasts } from '$lib/stores/toasts.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		recommendation: IndexRecommendation;
		onApply?: (rec: IndexRecommendation) => void;
		applying?: boolean;
	}

	let { recommendation: rec, onApply, applying = false }: Props = $props();

	const impactVariant = $derived(
		rec.impact === 'high' ? 'error' :
		rec.impact === 'medium' ? 'warning' : 'info'
	);

	async function copy() {
		await copyToClipboard(rec.sql);
		toasts.success('SQL copied');
	}

	let showQueries = $state(false);
</script>

<div class="rec-card">
	<div class="rec-header">
		<div class="rec-header-left">
			<Badge variant={impactVariant}>{rec.impact} impact</Badge>
			<span class="rec-table">
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M3 3h18v18H3z"/><path d="M3 9h18M3 15h18M9 3v18"/>
				</svg>
				{rec.table}
			</span>
		</div>
		<div class="rec-actions">
			<button class="rec-btn" onclick={copy} title="Copy SQL">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
					<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
				</svg>
			</button>
			{#if onApply}
				<button
					class="rec-btn rec-btn-apply"
					onclick={() => onApply(rec)}
					disabled={applying}
				>
					{#if applying}
						<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
							viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
						</svg>
						Applying…
					{:else}
						Apply
					{/if}
				</button>
			{/if}
		</div>
	</div>

	<p class="rec-title">{rec.title}</p>
	<p class="rec-reason">{rec.reason}</p>

	<pre class="rec-sql">{rec.sql}</pre>

	{#if rec.affected_queries?.length > 0}
		<button class="rec-queries-toggle" onclick={() => (showQueries = !showQueries)}>
			{showQueries ? '▾' : '▸'}
			{rec.affected_queries.length} affected {rec.affected_queries.length === 1 ? 'query' : 'queries'}
		</button>
		{#if showQueries}
			<div class="rec-queries">
				{#each rec.affected_queries as q (q)}
					<div class="rec-query">{q}</div>
				{/each}
			</div>
		{/if}
	{/if}
</div>

<style>
	.rec-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		box-shadow: var(--shadow-sm);
	}

	.rec-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.rec-header-left {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.rec-table {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: 0.6875rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
	}

	.rec-actions {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.rec-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 8px;
		font-size: 0.6875rem;
		font-weight: 500;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text-secondary);
		transition: background 100ms ease, color 100ms ease;
	}

	.rec-btn:hover { background: var(--surface); color: var(--text-primary); }
	.rec-btn:disabled { opacity: 0.5; cursor: not-allowed; }

	.rec-btn-apply {
		background: var(--brand-subtle);
		color: var(--brand);
		border-color: color-mix(in srgb, var(--brand) 30%, transparent);
	}
	.rec-btn-apply:hover { background: var(--brand); color: white; }

	.rec-title {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
		line-height: 1.4;
	}

	.rec-reason {
		font-size: 0.75rem;
		color: var(--text-secondary);
		margin: 0;
		line-height: 1.5;
	}

	.rec-sql {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 10px 12px;
		overflow-x: auto;
		white-space: pre-wrap;
		word-break: break-all;
		color: var(--text-primary);
		margin: 0;
		line-height: 1.6;
	}

	.rec-queries-toggle {
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		font-size: 0.6875rem;
		color: var(--text-muted);
		text-align: left;
		transition: color 100ms ease;
	}
	.rec-queries-toggle:hover { color: var(--brand); }

	.rec-queries {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 8px;
		background: var(--surface-subtle);
		border-radius: var(--radius-md);
		border: 1px solid var(--border);
	}

	.rec-query {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-secondary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		padding: 2px 0;
	}
</style>
