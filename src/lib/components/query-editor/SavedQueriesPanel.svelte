<!-- src/lib/components/query-editor/SavedQueriesPanel.svelte -->
<script lang="ts">
	import {
		listSavedQueries,
		saveQuery,
		deleteSavedQuery,
		type SavedQuery,
	} from '$lib/api/query';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { CalyphantError } from '$lib/api/client';
	import Input from '$lib/components/ui/Input.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import { onMount } from 'svelte';

	interface Props {
		connectionId: string;
		currentSql?: string;
		onselect: (sql: string) => void;
	}

	let { connectionId, currentSql = '', onselect }: Props = $props();

	let saved     = $state<SavedQuery[]>([]);
	let loading   = $state(true);
	let search    = $state('');
	let showSave  = $state(false);
	let saveName  = $state('');
	let saving    = $state(false);
	let deletingId = $state<string | null>(null);

	const filtered = $derived(
		saved.filter(q =>
			!search.trim() ||
			q.name.toLowerCase().includes(search.toLowerCase()) ||
			q.sql.toLowerCase().includes(search.toLowerCase())
		)
	);

	async function load() {
		loading = true;
		try {
			const res = await listSavedQueries(connectionId);
			saved = res.saved;
		} catch {
			toasts.error('Could not load saved queries');
		} finally {
			loading = false;
		}
	}

	async function handleSave() {
		if (!saveName.trim() || !currentSql.trim()) return;
		saving = true;
		try {
			const res = await saveQuery(connectionId, { name: saveName.trim(), sql: currentSql });
			toasts.success(`Saved "${res.name}"`);
			saveName  = '';
			showSave  = false;
			await load();
		} catch (err) {
			if (err instanceof CalyphantError) toasts.error(err.message);
			else toasts.error('Could not save query');
		} finally {
			saving = false;
		}
	}

	async function handleDelete(id: string, name: string) {
		deletingId = id;
		try {
			await deleteSavedQuery(connectionId, id);
			saved = saved.filter(q => q.id !== id);
			toasts.success(`Deleted "${name}"`);
		} catch {
			toasts.error('Could not delete query');
		} finally {
			deletingId = null;
		}
	}

	onMount(load);
</script>

<div class="saved-panel">
	<div class="sp-header">
		<span class="sp-title">Saved Queries</span>
		{#if currentSql.trim()}
			<button class="sp-save-toggle" onclick={() => (showSave = !showSave)}>
				{showSave ? '✕' : '+ Save current'}
			</button>
		{/if}
	</div>

	{#if showSave}
		<div class="sp-save-form">
			<Input
				placeholder="Query name…"
				bind:value={saveName}
				onkeydown={(e: KeyboardEvent) => { if (e.key === 'Enter') handleSave(); }}
			/>
			<Button variant="primary" size="sm" loading={saving} disabled={!saveName.trim()} onclick={handleSave}>
				Save
			</Button>
		</div>
	{/if}

	<div class="sp-search-wrap">
		<svg class="sp-search-icon" xmlns="http://www.w3.org/2000/svg" width="11" height="11"
			viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
		</svg>
		<input
			type="search"
			class="input sp-search"
			placeholder="Search saved…"
			bind:value={search}
			aria-label="Search saved queries"
		/>
	</div>

	<div class="sp-body">
		{#if loading}
			{#each Array(4) as _, i (i)}
				<div class="sp-skeleton">
					<Skeleton width="70%" height="13px" />
					<Skeleton width="95%" height="11px" />
				</div>
			{/each}

		{:else if saved.length === 0}
			<EmptyState title="No saved queries" description="Save queries to reuse them quickly." />

		{:else if filtered.length === 0}
			<EmptyState title="No matches" description='No queries match "{search}".' />

		{:else}
			{#each filtered as q (q.id)}
				<div class="sp-item">
					<button class="sp-item-load" onclick={() => onselect(q.sql)} title="Load query">
						<span class="sp-item-name">{q.name}</span>
						<code class="sp-item-sql">{q.sql.replace(/\s+/g, ' ').trim().slice(0, 60)}…</code>
						{#if q.tags?.length}
							<div class="sp-tags">
								{#each q.tags.slice(0, 3) as tag (tag)}
									<span class="sp-tag">{tag}</span>
								{/each}
							</div>
						{/if}
					</button>
					<button
						class="sp-item-delete"
						onclick={() => handleDelete(q.id, q.name)}
						disabled={deletingId === q.id}
						aria-label="Delete {q.name}"
						title="Delete"
					>
						{#if deletingId === q.id}
							<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="11" height="11"
								viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
							</svg>
						{:else}
							<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="2.5"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
							</svg>
						{/if}
					</button>
				</div>
			{/each}
		{/if}
	</div>
</div>

<style>
	.saved-panel {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--surface);
		border-left: 1px solid var(--border);
	}

	.sp-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 14px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.sp-title {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-secondary);
		letter-spacing: 0.03em;
		text-transform: uppercase;
	}

	.sp-save-toggle {
		font-size: 0.6875rem;
		color: var(--brand);
		background: none;
		border: none;
		cursor: pointer;
		padding: 0;
		font-weight: 500;
	}

	.sp-save-form {
		display: flex;
		gap: 6px;
		padding: 8px 10px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.sp-save-form :global(.flex) { flex: 1; }

	.sp-search-wrap {
		position: relative;
		display: flex;
		align-items: center;
		padding: 6px 10px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.sp-search-icon {
		position: absolute;
		left: 19px;
		color: var(--text-muted);
		pointer-events: none;
	}

	.sp-search { padding-left: 28px; font-size: 0.75rem; }

	.sp-body { flex: 1; overflow-y: auto; }

	.sp-skeleton {
		display: flex;
		flex-direction: column;
		gap: 5px;
		padding: 10px 14px;
		border-bottom: 1px solid var(--border);
	}

	.sp-item {
		display: flex;
		align-items: stretch;
		border-bottom: 1px solid var(--border);
		transition: background 80ms ease;
	}

	.sp-item:hover { background: var(--surface-subtle); }

	.sp-item-load {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 9px 14px;
		background: none;
		border: none;
		cursor: pointer;
		text-align: left;
		min-width: 0;
	}

	.sp-item-name {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sp-item-sql {
		font-family: var(--font-mono);
		font-size: 0.625rem;
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		background: none;
		border: none;
		padding: 0;
	}

	.sp-tags { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 2px; }

	.sp-tag {
		font-size: 0.5625rem;
		font-weight: 500;
		background: var(--brand-subtle);
		color: var(--brand);
		border: 1px solid color-mix(in srgb, var(--brand) 25%, transparent);
		border-radius: var(--radius-xs);
		padding: 1px 5px;
	}

	.sp-item-delete {
		padding: 9px 10px;
		background: none;
		border: none;
		cursor: pointer;
		color: var(--text-muted);
		flex-shrink: 0;
		display: flex;
		align-items: center;
		opacity: 0;
		transition: opacity 80ms, color 80ms, background 80ms;
	}

	.sp-item:hover .sp-item-delete { opacity: 1; }
	.sp-item-delete:hover { color: var(--error); background: var(--error-subtle); }
	.sp-item-delete:disabled { cursor: not-allowed; }
</style>
