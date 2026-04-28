<!-- src/routes/(app)/dashboard/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { listConnections, deleteConnection } from '$lib/api/connections';
	import type { Connection } from '$lib/api/connections';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { realtime } from '$lib/stores/realtime.svelte';
	import { formatDate } from '$lib/utils/format';

	import ConnectionCard from '$lib/components/connection/ConnectionCard.svelte';
	import SleepingDbBanner from '$lib/components/connection/SleepingDbBanner.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';

	let connections = $state<Connection[]>([]);
	let loading = $state(true);
	let error = $state('');
	let _deletingId = $state<string | null>(null);

	// Filter / search
	let search = $state('');

	const filtered = $derived(
		connections.filter(c =>
			!search.trim() ||
			c.name.toLowerCase().includes(search.toLowerCase()) ||
			c.host.toLowerCase().includes(search.toLowerCase()) ||
			c.database.toLowerCase().includes(search.toLowerCase())
		)
	);

	// Stats derived
	const onlineCount = $derived(connections.filter(c => c.status === 'active').length);
	const sleepingConns = $derived(connections.filter(c => c.cloud_provider !== 'local' && c.status === 'inactive'));

	async function load() {
		loading = true;
		error = '';
		try {
			const res = await listConnections();
			connections = res.items;
		} catch {
			error = 'Could not load connections. Please try again.';
		} finally {
			loading = false;
		}
	}

	async function handleDelete(conn: Connection) {
		const { id } = conn;
		_deletingId = id;
		try {
			await deleteConnection(id);
			connections = connections.filter(c => c.id !== id);
			toasts.success('Connection removed');
		} catch {
			toasts.error('Could not delete connection');
		} finally {
			_deletingId = null;
		}
	}

	onMount(() => {
		load();

		// Listen for realtime connection status changes
		const unsub = realtime.on('*', (event) => {
			// Re-fetch on schema changes to get updated metadata
			if ('connection_id' in event) load();
		});

		return unsub;
	});
</script>

<svelte:head>
	<title>Dashboard — Calyphant</title>
</svelte:head>

<div class="dashboard">
	<!-- ── Page header ── -->
	<header class="dash-header">
		<div class="dash-header-left">
			<h1 class="dash-title">Connections</h1>
			{#if !loading}
				<span class="dash-count" aria-label="{connections.length} connections, {onlineCount} online">
					{connections.length} total · {onlineCount} online
				</span>
			{/if}
		</div>

		<div class="dash-header-right">
			<!-- Search -->
			{#if connections.length > 0}
				<div class="dash-search-wrap">
					<svg class="dash-search-icon" xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
					</svg>
					<input
						type="search"
						class="input dash-search"
						placeholder="Filter connections…"
						bind:value={search}
						aria-label="Filter connections"
					/>
				</div>
			{/if}

			<a href="/connections/new" class="btn btn-primary">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
				</svg>
				New Connection
			</a>
		</div>
	</header>

	<!-- ── Sleeping db banners ── -->
	{#if sleepingConns.length > 0}
		<div class="dash-banners">
			{#each sleepingConns as conn (conn.id)}
				<SleepingDbBanner connectionId={conn.id} onawake={load} />
			{/each}
		</div>
	{/if}

	<!-- ── Content ── -->
	<main class="dash-content">
		{#if loading}
			<!-- Skeleton grid -->
			<div class="conn-grid">
				{#each Array(6) as _, i (i)}
					<div class="card conn-skeleton">
						<div class="sk-row">
							<Skeleton width="32px" height="32px" radius="8px" />
							<div class="sk-col">
								<Skeleton width="60%" height="14px" />
								<Skeleton width="80%" height="11px" />
							</div>
							<Skeleton width="56px" height="20px" radius="999px" />
						</div>
						<Skeleton height="11px" width="40%" />
						<div class="sk-actions">
							<Skeleton width="28px" height="28px" />
							<Skeleton width="28px" height="28px" />
							<Skeleton width="28px" height="28px" />
						</div>
					</div>
				{/each}
			</div>

		{:else if error}
			<EmptyState
				title="Failed to load connections"
				description={error}
			>
				{#snippet icon()}
					<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
						<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
					</svg>
				{/snippet}
				{#snippet action()}
					<button class="btn btn-secondary" onclick={load}>Try again</button>
				{/snippet}
			</EmptyState>

		{:else if connections.length === 0}
			<EmptyState
				title="No connections yet"
				description="Add your first PostgreSQL database to get started."
			>
				{#snippet icon()}
					<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
						<ellipse cx="12" cy="5" rx="9" ry="3"/>
						<path d="M3 5v14a9 3 0 0 0 18 0V5"/>
						<path d="M3 12a9 3 0 0 0 18 0"/>
						<line x1="12" y1="16" x2="12" y2="22"/>
						<line x1="9" y1="19" x2="15" y2="19"/>
					</svg>
				{/snippet}
				{#snippet action()}
					<a href="/connections/new" class="btn btn-primary">
						<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
						</svg>
						Add Connection
					</a>
				{/snippet}
			</EmptyState>

		{:else if filtered.length === 0}
			<EmptyState
				title="No matches"
				description='No connections match "{search}". Try a different search.'
			/>

		{:else}
			<div class="conn-grid">
				{#each filtered as conn (conn.id)}
					<ConnectionCard
						connection={conn}
						onDelete={handleDelete}
					/>
				{/each}

				<!-- Add new CTA card -->
				<a href="/connections/new" class="card conn-add-card" aria-label="Add new connection">
					<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
					</svg>
					<span>Add Connection</span>
				</a>
			</div>
		{/if}
	</main>

	<!-- ── Footer info ── -->
	{#if !loading && connections.length > 0}
		<footer class="dash-footer">
			<span>
				Workspace: <strong>{workspace.active?.name ?? '—'}</strong>
			</span>
			<span>·</span>
			<span>
				Last refreshed {formatDate(new Date())}
			</span>
			<button class="dash-refresh-btn" onclick={load} aria-label="Refresh connections">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
				</svg>
				Refresh
			</button>
		</footer>
	{/if}
</div>

<style>
	.dashboard {
		display: flex;
		flex-direction: column;
		gap: 0;
		min-height: 100%;
		padding: 32px;
		max-width: 1280px;
		margin: 0 auto;
	}

	/* ── Header ── */
	.dash-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 24px;
		flex-wrap: wrap;
	}

	.dash-header-left {
		display: flex;
		align-items: baseline;
		gap: 12px;
	}

	.dash-title {
		font-size: 1.375rem;
		font-weight: 700;
		letter-spacing: -0.025em;
		margin: 0;
		color: var(--text-primary);
	}

	.dash-count {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.dash-header-right {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.dash-search-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}

	.dash-search-icon {
		position: absolute;
		left: 10px;
		color: var(--text-muted);
		pointer-events: none;
	}

	.dash-search {
		padding-left: 30px;
		width: 220px;
	}

	/* ── Banners ── */
	.dash-banners {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-bottom: 20px;
	}

	/* ── Connection grid ── */
	.conn-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 16px;
	}

	/* Skeleton card */
	.conn-skeleton {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
	}

	.sk-row {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.sk-col {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.sk-actions {
		display: flex;
		gap: 4px;
		padding-top: 10px;
		border-top: 1px solid var(--border);
	}

	/* Add new CTA card */
	.conn-add-card {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 32px 16px;
		border: 2px dashed var(--border);
		border-radius: var(--radius-lg);
		background: transparent;
		color: var(--text-muted);
		text-decoration: none;
		font-size: 0.8125rem;
		font-weight: 500;
		cursor: pointer;
		transition: border-color 150ms ease, color 150ms ease, background 150ms ease;
		box-shadow: none;
	}

	.conn-add-card:hover {
		border-color: var(--brand);
		color: var(--brand);
		background: var(--brand-subtle);
		text-decoration: none;
	}

	/* ── Footer ── */
	.dash-footer {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 32px;
		padding-top: 16px;
		border-top: 1px solid var(--border);
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.dash-footer strong {
		color: var(--text-secondary);
		font-weight: 500;
	}

	.dash-refresh-btn {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 5px;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 0.75rem;
		color: var(--text-muted);
		padding: 4px 8px;
		border-radius: var(--radius-sm);
		transition: color 120ms ease, background 120ms ease;
	}

	.dash-refresh-btn:hover {
		color: var(--brand);
		background: var(--brand-subtle);
	}

	/* ── Content area ── */
	.dash-content {
		flex: 1;
	}

	/* ── Responsive ── */
	@media (max-width: 640px) {
		.dashboard {
			padding: 20px 16px;
		}

		.dash-header {
			flex-direction: column;
			align-items: flex-start;
		}

		.dash-header-right {
			width: 100%;
			flex-wrap: wrap;
		}

		.dash-search {
			width: 100%;
		}

		.conn-grid {
			grid-template-columns: 1fr;
		}
	}
</style>