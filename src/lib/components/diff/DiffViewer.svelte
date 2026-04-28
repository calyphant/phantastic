<!-- src/lib/components/diff/DiffViewer.svelte -->
<script lang="ts">
	import { type DiffResponse } from '$lib/api/schema-intelligence';
	import { copyToClipboard } from '$lib/utils/clipboard';
	import { SvelteSet } from 'svelte/reactivity';
	import { toasts } from '$lib/stores/toasts.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import DiffSummaryBanner from './DiffSummaryBanner.svelte';
	import DiffChangeRow from './DiffChangeRow.svelte';

	interface Props {
		diff: DiffResponse;
		onApply?: () => void;
		applying?: boolean;
	}

	let { diff, onApply, applying = false }: Props = $props();

	let expandedIds = new SvelteSet<number>();
	let showOnly     = $state<'all' | 'destructive' | 'additive'>('all');
	let expandAll    = $state(false);

	const filtered = $derived(() => {
		if (showOnly === 'destructive') return diff.changes.filter(c => c.is_destructive);
		if (showOnly === 'additive')   return diff.changes.filter(c => !c.is_destructive);
		return diff.changes;
	});

	function toggle(idx: number) {
		if (expandedIds.has(idx)) expandedIds.delete(idx);
		else expandedIds.add(idx);
	}

	function toggleAll() {
		expandAll = !expandAll;
		expandedIds.clear();
		if (expandAll) {
			filtered().forEach((_, i) => expandedIds.add(i));
		}
	}

	async function copyAllSql() {
		const sql = diff.sql || diff.changes.map(c => c.sql).filter(Boolean).join('\n\n');
		await copyToClipboard(sql);
		toasts.success(`Copied ${diff.changes.length} statements`);
	}
</script>

<div class="diff-viewer">
	<!-- Summary banner -->
	<DiffSummaryBanner {diff} {onApply} {applying} />

	{#if diff.changes.length > 0}
		<!-- Controls row -->
		<div class="dv-controls">
			<div class="dv-filter-tabs" role="group" aria-label="Filter changes">
				{#each ([
					['all',         'All',         diff.changes.length],
					['destructive', 'Destructive', diff.changes.filter(c => c.is_destructive).length],
					['additive',    'Additive',    diff.changes.filter(c => !c.is_destructive).length],
				] as const) as [val, label, count] (val)}
					<button
						class="dv-filter-btn"
						class:active={showOnly === val}
						onclick={() => (showOnly = val)}
					>
						{label}
						<span class="dv-filter-count">{count}</span>
					</button>
				{/each}
			</div>

			<div class="dv-actions">
				<button class="dv-action-btn" onclick={toggleAll}>
					{expandAll ? 'Collapse all' : 'Expand all'}
				</button>
				<button class="dv-action-btn" onclick={copyAllSql}>
					<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
						<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
					</svg>
					Copy all SQL
				</button>
			</div>
		</div>

		<!-- Changes list -->
		<div class="dv-changes">
			{#if filtered().length === 0}
				<EmptyState title="No {showOnly} changes" description="Try showing all changes." />
			{:else}
				{#each filtered() as change, i (i)}
					<DiffChangeRow
						{change}
						expanded={expandedIds.has(i)}
						ontoggle={() => toggle(i)}
					/>
				{/each}
			{/if}
		</div>
	{:else}
		<div class="dv-no-diff">
			<EmptyState
				title="Schemas are identical"
				description="No differences were found between the two schemas."
			>
				{#snippet icon()}
					<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="1.5"
						stroke-linecap="round" stroke-linejoin="round">
						<polyline points="20 6 9 17 4 12"/>
					</svg>
				{/snippet}
			</EmptyState>
		</div>
	{/if}
</div>

<style>
	.diff-viewer {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
	}

	.dv-controls {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 14px;
		border-bottom: 1px solid var(--border);
		background: var(--surface-subtle);
		flex-shrink: 0;
		flex-wrap: wrap;
		gap: 8px;
	}

	.dv-filter-tabs { display: flex; gap: 4px; }

	.dv-filter-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 80ms, color 80ms, border-color 80ms;
	}

	.dv-filter-btn:hover { color: var(--text-primary); background: var(--surface); border-color: var(--border); }
	.dv-filter-btn.active { background: var(--brand-subtle); color: var(--brand); border-color: color-mix(in srgb, var(--brand) 30%, transparent); }

	.dv-filter-count {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 5px;
		line-height: 1.6;
	}

	.dv-filter-btn.active .dv-filter-count {
		background: color-mix(in srgb, var(--brand) 15%, transparent);
		border-color: color-mix(in srgb, var(--brand) 25%, transparent);
		color: var(--brand);
	}

	.dv-actions { display: flex; gap: 6px; }

	.dv-action-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--text-secondary);
		transition: background 80ms, color 80ms;
	}
	.dv-action-btn:hover { background: var(--surface-subtle); color: var(--text-primary); }

	.dv-changes { flex: 1; overflow-y: auto; }
	.dv-no-diff { flex: 1; }
</style>
