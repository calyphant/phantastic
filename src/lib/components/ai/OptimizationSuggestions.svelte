<!-- src/lib/components/ai/OptimizationSuggestions.svelte -->
<script lang="ts">
	import type { IndexRecommendation } from '$lib/api/monitoring';
	import RecommendationCard from '$lib/components/monitoring/RecommendationCard.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';

	interface Props {
		recommendations: IndexRecommendation[];
		loading?: boolean;
		loaded?: boolean;
		note?: string;
		onAnalyze?: () => void;
		onApply?: (rec: IndexRecommendation) => void;
		applyingId?: string | null;
	}

	let {
		recommendations,
		loading = false,
		loaded = false,
		note = '',
		onAnalyze,
		onApply,
		applyingId = null,
	}: Props = $props();
</script>

<div class="opt-sugg">
	<div class="opt-header">
		<div class="opt-header-left">
			<span class="opt-icon" aria-hidden="true">✦</span>
			<span class="opt-title">AI Optimization</span>
		</div>
		{#if loaded}
			<Badge variant="pulse">{recommendations.length} suggestion{recommendations.length !== 1 ? 's' : ''}</Badge>
		{:else if !loading && onAnalyze}
			<Button variant="ghost" size="sm" onclick={onAnalyze}>
				Analyze
			</Button>
		{/if}
	</div>

	{#if loading}
		<div class="opt-loading">
			{#each Array(2) as _, i (i)}
				<div class="opt-skeleton">
					<div class="opt-sk-row">
						<Skeleton width="60px" height="18px" radius="999px" />
						<Skeleton width="80px" height="11px" />
					</div>
					<Skeleton width="70%" height="13px" />
					<Skeleton height="11px" />
					<Skeleton height="48px" radius="var(--radius-md)" />
				</div>
			{/each}
		</div>

	{:else if loaded && recommendations.length === 0}
		<div class="opt-clean">
			<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="20 6 9 17 4 12"/>
			</svg>
			No suggestions — schema looks well optimized.
		</div>

	{:else if loaded}
		<div class="opt-list">
			{#each recommendations as rec (rec.title)}
				<RecommendationCard
					recommendation={rec}
					onApply={onApply}
					applying={applyingId === rec.title}
				/>
			{/each}
		</div>
		{#if note}
			<p class="opt-note">{note}</p>
		{/if}

	{:else}
		<div class="opt-prompt">
			<p>Get AI-powered index recommendations based on your slow queries and schema analysis.</p>
			{#if onAnalyze}
				<button class="opt-analyze-btn" onclick={onAnalyze}>
					<span aria-hidden="true">✦</span>
					Run analysis
				</button>
			{/if}
		</div>
	{/if}
</div>

<style>
	.opt-sugg {
		background: var(--surface);
		border: 1px solid var(--border);
		border-left: 3px solid var(--pulse);
		border-radius: var(--radius-lg);
		padding: 16px;
		box-shadow: var(--shadow-sm);
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.opt-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.opt-header-left {
		display: flex;
		align-items: center;
		gap: 7px;
	}

	.opt-icon {
		color: var(--pulse);
		font-size: 0.9375rem;
	}

	.opt-title {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.opt-loading {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.opt-skeleton {
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 7px;
	}

	.opt-sk-row { display: flex; align-items: center; gap: 8px; }

	.opt-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.opt-clean {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.8125rem;
		color: var(--success);
		padding: 4px 0;
	}

	.opt-prompt {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.opt-prompt p {
		font-size: 0.8125rem;
		color: var(--text-muted);
		margin: 0;
		line-height: 1.5;
	}

	.opt-analyze-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 14px;
		background: var(--pulse-subtle);
		color: var(--pulse);
		border: 1px solid color-mix(in srgb, var(--pulse) 30%, transparent);
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.8125rem;
		font-weight: 500;
		align-self: flex-start;
		transition: background 100ms;
	}
	.opt-analyze-btn:hover { background: color-mix(in srgb, var(--pulse) 15%, transparent); }

	.opt-note {
		font-size: 0.6875rem;
		color: var(--text-muted);
		margin: 0;
		font-style: italic;
	}
</style>
