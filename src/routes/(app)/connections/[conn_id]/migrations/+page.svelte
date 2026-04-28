<!-- src/routes/(app)/connections/[conn_id]/migrations/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import {
		listMigrations,
		getMigrationConflicts,
		type Migration,
		type ConflictsResponse,
	} from '$lib/api/migrations';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { realtime } from '$lib/stores/realtime.svelte';

	import MigrationItem     from '$lib/components/migrations/MigrationItem.svelte';
	import MigrationDetail   from '$lib/components/migrations/MigrationDetail.svelte';
	import CreateMigrationForm from '$lib/components/migrations/CreateMigrationForm.svelte';
	import ApplyAllButton    from '$lib/components/migrations/ApplyAllButton.svelte';
	import Badge             from '$lib/components/ui/Badge.svelte';
	import Button            from '$lib/components/ui/Button.svelte';
	import Skeleton          from '$lib/components/ui/Skeleton.svelte';
	import EmptyState        from '$lib/components/ui/EmptyState.svelte';

	const connId = $derived($page.params.conn_id as string);

	// ── State ────────────────────────────────────────────────────────
	let migrations     = $state<Migration[]>([]);
	let conflicts      = $state<ConflictsResponse | null>(null);
	let loading        = $state(true);
	let conflictLoading = $state(false);
	let selectedId     = $state<string | null>(null);
	let showCreate     = $state(false);
	let filter         = $state<'all' | 'pending' | 'applied'>('all');
	let search         = $state('');

	// ── Derived ───────────────────────────────────────────────────────
	const filtered = $derived(() => {
		let list = migrations;
		if (filter === 'pending') list = list.filter(m => !m.applied);
		if (filter === 'applied') list = list.filter(m =>  m.applied);
		if (search.trim()) {
			const q = search.trim().toLowerCase();
			list = list.filter(m =>
				m.label.toLowerCase().includes(q) ||
				m.version.includes(q) ||
				m.up_sql.toLowerCase().includes(q)
			);
		}
		return list;
	});

	const pendingCount  = $derived(migrations.filter(m => !m.applied).length);
	const appliedCount  = $derived(migrations.filter(m =>  m.applied).length);
	const conflictCount = $derived(migrations.filter(m => m.has_conflict).length);

	const selected = $derived(migrations.find(m => m.id === selectedId) ?? null);

	// ── Load ─────────────────────────────────────────────────────────
	async function load() {
		loading = true;
		try {
			const res = await listMigrations(connId);
			migrations = res;
			// Auto-select first if nothing selected
			if (!selectedId && res.length > 0) selectedId = res[0].id;
		} catch {
			toasts.error('Could not load migrations');
		} finally {
			loading = false;
		}
	}

	async function loadConflicts() {
		conflictLoading = true;
		try {
			conflicts = await getMigrationConflicts(connId);
		} catch {
			// Non-fatal
		} finally {
			conflictLoading = false;
		}
	}

	// ── Handlers ─────────────────────────────────────────────────────
	function handleCreated(m: Migration) {
		migrations = [m, ...migrations];
		selectedId = m.id;
		showCreate = false;
	}

	function handleUpdated(updated: Migration) {
		migrations = migrations.map(m => m.id === updated.id ? updated : m);
	}

	function handleDeleted(id: string) {
		migrations = migrations.filter(m => m.id !== id);
		if (selectedId === id) {
			selectedId = migrations[0]?.id ?? null;
		}
	}

	onMount(() => {
		load();
		loadConflicts();

		// Re-load on migration events
		const unsub = realtime.on('*', (event) => {
			if (event.event === 'migration_applied' || event.event === 'migration_rolled_back') {
				load();
			}
		});
		return unsub;
	});

	const conn = $derived(workspace.connection);
</script>

<svelte:head>
	<title>Migrations — {conn?.name ?? 'Connection'} — Calyphant</title>
</svelte:head>

<div class="migrations-page">

	<div class="mg-list-panel">
		<div class="mg-list-header">
			<div class="mg-list-title-row">
				<h1 class="mg-list-title">Migrations</h1>
				<div class="mg-list-counts">
					{#if pendingCount > 0}
						<Badge variant="warning">{pendingCount} pending</Badge>
					{/if}
					{#if conflictCount > 0}
						<Badge variant="error">{conflictCount} conflict{conflictCount !== 1 ? 's' : ''}</Badge>
					{/if}
				</div>
			</div>

			<div class="mg-list-actions">
				<ApplyAllButton
					connectionId={connId}
					{pendingCount}
					onApplied={load}
				/>
				<Button
					variant="secondary"
					onclick={() => { showCreate = !showCreate; selectedId = null; }}
					aria-pressed={showCreate}
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
					</svg>
					New
				</Button>
			</div>

			{#if conflicts && conflicts.conflicted_count > 0 && !conflictLoading}
				<button
					class="mg-conflict-banner"
					onclick={() => { filter = 'pending'; }}
					aria-label="View conflicted migrations"
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
						<line x1="12" y1="9" x2="12" y2="13"/>
						<line x1="12" y1="17" x2="12.01" y2="17"/>
					</svg>
					<span>{conflicts.summary}</span>
				</button>
			{/if}

			<div class="mg-filter-tabs" role="tablist" aria-label="Filter migrations">
				{#each ([
					['all',     'All',     migrations.length],
					['pending', 'Pending', pendingCount],
					['applied', 'Applied', appliedCount],
				] as const) as [val, label, count] (val)}
					<button
						class="mg-filter-tab"
						class:active={filter === val}
						role="tab"
						aria-selected={filter === val}
						onclick={() => (filter = val)}
					>
						{label}
						<span class="mg-filter-count">{count}</span>
					</button>
				{/each}
			</div>

			<div class="mg-search-wrap">
				<svg class="mg-search-icon" xmlns="http://www.w3.org/2000/svg" width="12" height="12"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
				</svg>
				<input
					type="search"
					class="input mg-search"
					placeholder="Search migrations…"
					bind:value={search}
					aria-label="Search migrations"
				/>
			</div>
		</div>

		<div class="mg-list-body">
			{#if loading}
				{#each Array(6) as _, i (i)}
					<div class="mg-skeleton">
						<div class="mg-sk-row">
							<Skeleton width="6px" height="6px" radius="50%" />
							<div class="mg-sk-col">
								<Skeleton width="65%" height="13px" />
								<Skeleton width="45%" height="11px" />
							</div>
							<Skeleton width="56px" height="18px" radius="999px" />
						</div>
					</div>
				{/each}

			{:else if migrations.length === 0}
				<EmptyState
					title="No migrations yet"
					description="Create your first migration to start tracking schema changes."
				>
					{#snippet icon()}
						<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="1.5"
							stroke-linecap="round" stroke-linejoin="round">
							<polyline points="17 1 21 5 17 9"/>
							<path d="M3 11V9a4 4 0 0 1 4-4h14"/>
							<polyline points="7 23 3 19 7 15"/>
							<path d="M21 13v2a4 4 0 0 1-4 4H3"/>
						</svg>
					{/snippet}
					{#snippet action()}
						<Button variant="primary" onclick={() => (showCreate = true)}>
							Create first migration
						</Button>
					{/snippet}
				</EmptyState>

			{:else if filtered().length === 0}
				<EmptyState
					title="No matches"
					description={search ? `No migrations match "${search}"` : `No ${filter} migrations`}
				/>

			{:else}
				<div class="mg-list-items">
					{#each filtered() as m (m.id)}
						<MigrationItem
							migration={m}
							selected={selectedId === m.id && !showCreate}
							onclick={() => { selectedId = m.id; showCreate = false; }}
						/>
					{/each}
				</div>
			{/if}
		</div>

		{#if !loading && migrations.length > 0}
			<div class="mg-list-footer">
				<button class="mg-refresh-btn" onclick={load} aria-label="Refresh migrations">
					<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<polyline points="23 4 23 10 17 10"/>
						<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
					</svg>
					Refresh
				</button>
				<span class="mg-list-summary">
					{filtered().length} of {migrations.length}
				</span>
			</div>
		{/if}
	</div>

	<div class="mg-detail-panel">
		{#if showCreate}
			<div class="mg-create-wrap">
				<div class="mg-create-header">
					<h2 class="mg-create-title">New migration</h2>
					<button class="mg-create-close" onclick={() => (showCreate = false)} aria-label="Close">
						<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2.5"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
						</svg>
					</button>
				</div>
				<div class="mg-create-body">
					<CreateMigrationForm
						connectionId={connId}
						onCreated={handleCreated}
						onCancel={() => (showCreate = false)}
					/>
				</div>
			</div>

		{:else if selected}
			<MigrationDetail
				migration={selected}
				connectionId={connId}
				onUpdated={handleUpdated}
				onDeleted={handleDeleted}
			/>

		{:else if loading}
			<div class="mg-detail-loading">
				<div class="mg-dl-inner">
					{#each Array(3) as _, i (i)}
						<Skeleton height="16px" />
					{/each}
				</div>
			</div>

		{:else}
			<EmptyState
				title="Select a migration"
				description="Choose a migration from the list to view details, apply, or rollback."
			>
				{#snippet icon()}
					<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="1.5"
						stroke-linecap="round" stroke-linejoin="round">
						<polyline points="17 1 21 5 17 9"/>
						<path d="M3 11V9a4 4 0 0 1 4-4h14"/>
						<polyline points="7 23 3 19 7 15"/>
						<path d="M21 13v2a4 4 0 0 1-4 4H3"/>
					</svg>
				{/snippet}
			</EmptyState>
		{/if}
	</div>
</div>

<style>
	.migrations-page {
		display: grid;
		grid-template-columns: 340px 1fr;
		height: 100%;
		overflow: hidden;
	}

	/* ── Left panel ── */
	.mg-list-panel {
		display: flex;
		flex-direction: column;
		height: 100%;
		border-right: 1px solid var(--border);
		overflow: hidden;
		background: var(--surface);
	}

	.mg-list-header {
		padding: 16px 16px 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
		flex-shrink: 0;
		border-bottom: 1px solid var(--border);
		padding-bottom: 10px;
	}

	.mg-list-title-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.mg-list-title {
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		flex: 1;
	}

	.mg-list-counts {
		display: flex;
		gap: 4px;
	}

	.mg-list-actions {
		display: flex;
		gap: 6px;
		align-items: center;
	}

	/* Conflict banner */
	.mg-conflict-banner {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 7px 10px;
		background: var(--warning-subtle);
		border: 1px solid color-mix(in srgb, var(--warning) 30%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.75rem;
		color: var(--warning);
		cursor: pointer;
		text-align: left;
		width: 100%;
		transition: background 100ms ease;
	}
	.mg-conflict-banner:hover { background: color-mix(in srgb, var(--warning) 12%, var(--surface)); }

	/* Filter tabs */
	.mg-filter-tabs {
		display: flex;
		gap: 0;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 2px;
	}

	.mg-filter-tab {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		padding: 4px 8px;
		background: none;
		border: none;
		border-radius: calc(var(--radius-md) - 2px);
		cursor: pointer;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 100ms ease, color 100ms ease;
	}

	.mg-filter-tab:hover { color: var(--text-primary); }
	.mg-filter-tab.active { background: var(--surface); color: var(--text-primary);
		box-shadow: var(--shadow-xs); }

	.mg-filter-count {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 5px;
		color: var(--text-muted);
		line-height: 1.6;
	}

	.mg-filter-tab.active .mg-filter-count {
		background: var(--brand-subtle);
		border-color: color-mix(in srgb, var(--brand) 25%, transparent);
		color: var(--brand);
	}

	/* Search */
	.mg-search-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}

	.mg-search-icon {
		position: absolute;
		left: 10px;
		color: var(--text-muted);
		pointer-events: none;
	}

	.mg-search { padding-left: 30px; font-size: 0.8125rem;
	}

	/* List body */
	.mg-list-body {
		flex: 1;
		overflow-y: auto;
		padding: 8px;
	}

	.mg-list-items {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	/* Skeleton */
	.mg-skeleton {
		padding: 10px 12px;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
	}

	.mg-sk-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.mg-sk-col {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	/* Footer */
	.mg-list-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 12px;
		border-top: 1px solid var(--border);
		flex-shrink: 0;
	}

	.mg-refresh-btn {
		display: flex;
		align-items: center;
		gap: 4px;
		background: none;
		border: none;
		padding: 3px 6px;
		border-radius: var(--radius-sm);
		font-size: 0.625rem;
		color: var(--text-muted);
		cursor: pointer;
		transition: color 100ms ease, background 100ms ease;
	}

	.mg-refresh-btn:hover { color: var(--brand); background: var(--brand-subtle); }

	.mg-list-summary {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
	}

	/* ── Right panel ── */
	.mg-detail-panel {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	/* Create form wrapper */
	.mg-create-wrap {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--surface);
	}

	.mg-create-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 16px 20px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.mg-create-title {
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
	}

	.mg-create-close {
		background: none;
		border: none;
		padding: 4px;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-md);
		display: flex;
		transition: color 100ms ease, background 100ms ease;
	}

	.mg-create-close:hover { color: var(--text-primary); background: var(--surface-subtle); }

	.mg-create-body {
		flex: 1;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	/* Detail loading state */
	.mg-detail-loading {
		padding: 24px;
	}

	.mg-dl-inner {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	/* ── Responsive ── */
	@media (max-width: 768px) {
		.migrations-page {
			grid-template-columns: 1fr;
		}

		.mg-detail-panel {
			display: none;
		}

		.migrations-page:has(.mg-detail-panel [class]) .mg-list-panel {
			display: none;
		}
	}
</style>