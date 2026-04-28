<!-- src/lib/components/diff/DiffSummaryBanner.svelte -->
<script lang="ts">
	import type { DiffResponse } from '$lib/api/schema-intelligence';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		diff: DiffResponse;
		onApply?: () => void;
		applying?: boolean;
	}

	let { diff, onApply, applying = false }: Props = $props();

	const addCount     = $derived(diff.changes.filter(c => c.kind.endsWith('_created') || c.kind.endsWith('_added')).length);
	const dropCount    = $derived(diff.changes.filter(c => c.kind.endsWith('_dropped')).length);
	const alterCount   = $derived(diff.changes.filter(c => c.kind.endsWith('_altered') || c.kind.endsWith('_renamed') || c.kind.endsWith('_set')).length);
</script>

<div class="diff-summary" class:has-destructive={diff.has_destructive_changes}>
	<div class="ds-left">
		<div class="ds-source-info">
			<span class="ds-label">{diff.source_label}</span>
			<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="5" y1="12" x2="19" y2="12"/>
				<polyline points="12 5 19 12 12 19"/>
			</svg>
			<span class="ds-label">{diff.target_label}</span>
		</div>

		<div class="ds-counts">
			{#if addCount > 0}
				<span class="ds-count ds-count-add">+{addCount} added</span>
			{/if}
			{#if dropCount > 0}
				<span class="ds-count ds-count-drop">−{dropCount} dropped</span>
			{/if}
			{#if alterCount > 0}
				<span class="ds-count ds-count-alter">~{alterCount} changed</span>
			{/if}
			{#if diff.changes.length === 0}
				<span class="ds-count ds-no-changes">No differences</span>
			{/if}
		</div>

		{#if diff.summary}
			<p class="ds-summary">{diff.summary}</p>
		{/if}
	</div>

	<div class="ds-right">
		{#if diff.has_destructive_changes}
			<Badge variant="error">
				<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
				</svg>
				Destructive changes
			</Badge>
		{/if}

		{#if onApply && diff.changes.length > 0}
			<button
				class="ds-apply-btn"
				class:danger={diff.has_destructive_changes}
				onclick={onApply}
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
					Create migration from diff
				{/if}
			</button>
		{/if}
	</div>
</div>

<style>
	.diff-summary {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		padding: 14px 16px;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		flex-wrap: wrap;
	}

	.diff-summary.has-destructive {
		background: color-mix(in srgb, var(--error) 3%, var(--surface));
		border-bottom-color: color-mix(in srgb, var(--error) 20%, transparent);
	}

	.ds-left { display: flex; flex-direction: column; gap: 6px; }

	.ds-source-info {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.8125rem;
	}

	.ds-label {
		font-family: var(--font-mono);
		font-weight: 600;
		color: var(--text-primary);
	}

	.ds-counts { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }

	.ds-count {
		font-size: 0.75rem;
		font-family: var(--font-mono);
		font-weight: 600;
		padding: 2px 8px;
		border-radius: var(--radius-sm);
	}

	.ds-count-add   { color: var(--success); background: var(--success-subtle); }
	.ds-count-drop  { color: var(--error);   background: var(--error-subtle);   }
	.ds-count-alter { color: var(--warning);  background: var(--warning-subtle); }
	.ds-no-changes  { color: var(--text-muted); }

	.ds-summary { font-size: 0.75rem; color: var(--text-muted); margin: 0; }

	.ds-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

	.ds-apply-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 14px;
		background: var(--brand);
		color: white;
		border: none;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.8125rem;
		font-weight: 600;
		transition: background 100ms ease;
	}

	.ds-apply-btn:hover:not(:disabled) { background: var(--brand-hover); }
	.ds-apply-btn.danger { background: var(--error); }
	.ds-apply-btn.danger:hover:not(:disabled) { filter: brightness(1.08); }
	.ds-apply-btn:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
