<!-- src/lib/components/query-editor/QueryHistoryPanel.svelte -->
<script lang="ts">
	import { getQueryHistory, clearQueryHistory, type QueryHistoryItem } from '$lib/api/query';
	import { formatRelativeTime, formatDurationMs } from '$lib/utils/format';
	import { toasts } from '$lib/stores/toasts.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import { onMount } from 'svelte';

	interface Props {
		connectionId: string;
		onselect: (sql: string) => void;
	}

	let { connectionId, onselect }: Props = $props();

	let history  = $state<QueryHistoryItem[]>([]);
	let loading  = $state(true);
	let clearing = $state(false);

	async function load() {
		loading = true;
		try {
			const res = await getQueryHistory(connectionId, { limit: 50 });
			history = res.history;
		} catch {
			toasts.error('Could not load history');
		} finally {
			loading = false;
		}
	}

	async function clearAll() {
		clearing = true;
		try {
			await clearQueryHistory(connectionId);
			history = [];
			toasts.success('History cleared');
		} catch {
			toasts.error('Could not clear history');
		} finally {
			clearing = false;
		}
	}

	function truncate(sql: string, max = 80): string {
		const clean = sql.replace(/\s+/g, ' ').trim();
		return clean.length > max ? clean.slice(0, max) + '…' : clean;
	}

	onMount(load);
</script>

<div class="history-panel">
	<div class="hp-header">
		<span class="hp-title">Query History</span>
		{#if history.length > 0}
			<button class="hp-clear" onclick={clearAll} disabled={clearing}>
				{clearing ? 'Clearing…' : 'Clear all'}
			</button>
		{/if}
	</div>

	<div class="hp-body">
		{#if loading}
			{#each Array(5) as _, i (i)}
				<div class="hp-skeleton">
					<Skeleton width="90%" height="12px" />
					<Skeleton width="50%" height="10px" />
				</div>
			{/each}

		{:else if history.length === 0}
			<EmptyState title="No history" description="Queries you run will appear here." />

		{:else}
			{#each history as item (item.id)}
				<button class="hp-item" onclick={() => onselect(item.sql)}>
					<div class="hp-item-top">
						<code class="hp-sql">{truncate(item.sql)}</code>
					</div>
					<div class="hp-item-meta">
						<span class="hp-time">{formatRelativeTime(item.executed_at)}</span>
						{#if item.error}
							<span class="hp-error-badge">error</span>
						{:else}
							<span class="hp-rows">{item.row_count.toLocaleString()} rows</span>
							<span class="hp-dur">{formatDurationMs(item.duration_ms)}</span>
						{/if}
					</div>
				</button>
			{/each}
		{/if}
	</div>
</div>

<style>
	.history-panel {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--surface);
		border-left: 1px solid var(--border);
	}

	.hp-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 14px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.hp-title {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-secondary);
		letter-spacing: 0.03em;
		text-transform: uppercase;
	}

	.hp-clear {
		font-size: 0.6875rem;
		color: var(--text-muted);
		background: none;
		border: none;
		cursor: pointer;
		padding: 0;
		transition: color 100ms ease;
	}
	.hp-clear:hover { color: var(--error); }

	.hp-body { flex: 1; overflow-y: auto; }

	.hp-skeleton {
		display: flex;
		flex-direction: column;
		gap: 5px;
		padding: 10px 14px;
		border-bottom: 1px solid var(--border);
	}

	.hp-item {
		display: flex;
		flex-direction: column;
		gap: 4px;
		width: 100%;
		padding: 9px 14px;
		background: none;
		border: none;
		border-bottom: 1px solid var(--border);
		cursor: pointer;
		text-align: left;
		transition: background 80ms ease;
	}
	.hp-item:hover { background: var(--surface-subtle); }

	.hp-sql {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		display: block;
		background: none;
		border: none;
		padding: 0;
	}

	.hp-item-meta {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.hp-time  { font-size: 0.625rem; color: var(--text-muted); }
	.hp-rows  { font-size: 0.625rem; color: var(--text-muted); font-family: var(--font-mono); }
	.hp-dur   { font-size: 0.625rem; color: var(--text-muted); font-family: var(--font-mono); margin-left: auto; }

	.hp-error-badge {
		font-size: 0.5625rem;
		font-weight: 600;
		background: var(--error-subtle);
		color: var(--error);
		border-radius: var(--radius-xs);
		padding: 1px 5px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
</style>
