<!-- src/routes/(app)/connections/[conn_id]/extensions/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import {
		listExtensions,
		enableExtension,
		disableExtension,
		type Extension,
		type ExtensionCategory,
	} from '$lib/api/extensions';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	import ExtensionGrid         from '$lib/components/extensions/ExtensionGrid.svelte';
	import ExtensionDetailDrawer from '$lib/components/extensions/ExtensionDetailDrawer.svelte';
	import Button                from '$lib/components/ui/Button.svelte';
	import Skeleton              from '$lib/components/ui/Skeleton.svelte';

	const connId = $derived($page.params.conn_id as string);

	// ── State ────────────────────────────────────────────────────────
	let allExtensions  = $state<Extension[]>([]);
	let loading        = $state(true);
	let installedCount = $state(0);
	let totalAvailable = $state(0);
	let unknownCount   = $state(0);

	let search          = $state('');
	let categoryFilter  = $state<ExtensionCategory | 'all' | 'installed'>('all');
	let drawerExt       = $state<Extension | null>(null);
	let installingId    = $state<string | null>(null);
	let uninstallingId  = $state<string | null>(null);

	// ── Derived ───────────────────────────────────────────────────────
	const categories = $derived<(ExtensionCategory | 'all' | 'installed')[]>([
		'all', 'installed',
		'ai', 'data_types', 'geospatial', 'language', 'monitoring',
		'performance', 'search', 'security', 'time_series', 'utility', 'other',
	]);

	const filtered = $derived(() => {
		let list = allExtensions;

		if (categoryFilter === 'installed') {
			list = list.filter(e => e.installed);
		} else if (categoryFilter !== 'all') {
			list = list.filter(e => e.category === categoryFilter);
		}

		if (search.trim()) {
			const q = search.trim().toLowerCase();
			list = list.filter(e =>
				e.name.toLowerCase().includes(q) ||
				e.display_name.toLowerCase().includes(q) ||
				e.description.toLowerCase().includes(q)
			);
		}

		return list;
	});

	const categoryCounts = $derived(() => {
		const counts: Record<string, number> = { all: allExtensions.length, installed: installedCount };
		for (const ext of allExtensions) {
			counts[ext.category] = (counts[ext.category] ?? 0) + 1;
		}
		return counts;
	});

	// ── Load ─────────────────────────────────────────────────────────
	async function load() {
		loading = true;
		try {
			const res = await listExtensions(connId);
			allExtensions  = res.extensions;
			installedCount = res.installed_count;
			totalAvailable = res.total_available;
			unknownCount   = res.unknown_count;
		} catch {
			toasts.error('Could not load extensions');
		} finally {
			loading = false;
		}
	}

	// ── Install ───────────────────────────────────────────────────────
	async function handleInstall(ext: Extension) {
		installingId = ext.name;
		try {
			const updated = await enableExtension(connId, { name: ext.name });
			allExtensions = allExtensions.map(e => e.name === ext.name ? updated : e);
			installedCount++;
			toasts.success(`${ext.display_name} installed`);
			if (drawerExt?.name === ext.name) drawerExt = updated;
		} catch (e: unknown) {
			toasts.error(`Install failed: ${(e as Error)?.message ?? 'Unknown error'}`);
		} finally {
			installingId = null;
		}
	}

	// ── Uninstall ─────────────────────────────────────────────────────
	async function handleUninstall(ext: Extension) {
		uninstallingId = ext.name;
		try {
			await disableExtension(connId, ext.name);
			allExtensions = allExtensions.map(e =>
				e.name === ext.name ? { ...e, installed: false, installed_version: null } : e
			);
			installedCount = Math.max(0, installedCount - 1);
			toasts.success(`${ext.display_name} removed`);
			if (drawerExt?.name === ext.name) drawerExt = { ...ext, installed: false, installed_version: null };
		} catch (e: unknown) {
			toasts.error(`Remove failed: ${(e as Error)?.message ?? 'Unknown error'}`);
		} finally {
			uninstallingId = null;
		}
	}

	function handleDetails(ext: Extension) { drawerExt = ext; }

	onMount(load);

	const conn = $derived(workspace.connection);
</script>

<svelte:head>
	<title>Extensions — {conn?.name ?? 'Connection'} — Calyphant</title>
</svelte:head>

<div class="ext-page">
	<!-- ── Header ── -->
	<header class="ext-header">
		<div class="ext-header-left">
			<h1 class="ext-title">Extensions</h1>
			{#if !loading}
				<div class="ext-header-stats">
					<span class="ext-stat">
						<span class="ext-stat-val">{installedCount}</span> installed
					</span>
					<span class="ext-stat-sep">·</span>
					<span class="ext-stat">
						<span class="ext-stat-val">{totalAvailable}</span> available
					</span>
					{#if unknownCount > 0}
						<span class="ext-stat-sep">·</span>
						<span class="ext-stat muted">{unknownCount} unrecognized</span>
					{/if}
				</div>
			{:else}
				<Skeleton width="180px" height="14px" />
			{/if}
		</div>

		<div class="ext-header-right">
			<!-- Search -->
			<div class="ext-search-wrap">
				<svg class="ext-search-icon" xmlns="http://www.w3.org/2000/svg" width="13" height="13"
					viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="11" cy="11" r="8"/>
					<line x1="21" y1="21" x2="16.65" y2="16.65"/>
				</svg>
				<input
					type="search"
					class="input ext-search"
					placeholder="Search extensions…"
					bind:value={search}
					aria-label="Search extensions"
				/>
			</div>

			<Button variant="ghost" size="sm" onclick={load} aria-label="Refresh extensions">
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="23 4 23 10 17 10"/>
					<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
				</svg>
			</Button>
		</div>
	</header>

	<div class="ext-body">
		<!-- ── Category sidebar ── -->
		<nav class="ext-sidebar" aria-label="Filter by category">
			{#each categories as cat (cat)}
				<button
					class="ext-cat-btn"
					class:active={categoryFilter === cat}
					onclick={() => (categoryFilter = cat)}
					aria-pressed={categoryFilter === cat}
				>
					<span class="ext-cat-label">
						{#if cat === 'all'}All
						{:else if cat === 'installed'}Installed
						{:else}{cat.replace('_', ' ')}
						{/if}
					</span>
					{#if !loading}
						<span class="ext-cat-count">{categoryCounts()[cat] ?? 0}</span>
					{/if}
				</button>
			{/each}
		</nav>

		<!-- ── Extension grid ── -->
		<main class="ext-main">
			{#if !loading && filtered().length === 0 && (search || categoryFilter !== 'all')}
				<div class="ext-no-results">
					<div class="ext-nr-inner">
						<span class="ext-nr-icon" aria-hidden="true">⊘</span>
						<p class="ext-nr-title">No extensions found</p>
						<p class="ext-nr-desc">
							{#if search}
								No extensions match <strong>"{search}"</strong>.
							{:else if categoryFilter === 'installed'}
								No extensions installed yet. Browse and install from the categories.
							{:else}
								No extensions in this category.
							{/if}
						</p>
						{#if search || categoryFilter !== 'all'}
							<button
								class="ext-clear-btn"
								onclick={() => { search = ''; categoryFilter = 'all'; }}
							>
								Clear filters
							</button>
						{/if}
					</div>
				</div>
			{:else}
				<div class="ext-grid-wrap">
					{#if !loading && search}
						<p class="ext-results-label">
							{filtered().length} result{filtered().length !== 1 ? 's' : ''} for <strong>"{search}"</strong>
						</p>
					{/if}
					<ExtensionGrid
						extensions={filtered()}
						{loading}
						oninstall={handleInstall}
						onuninstall={handleUninstall}
						ondetails={handleDetails}
						{installingId}
						{uninstallingId}
					/>
				</div>
			{/if}
		</main>
	</div>
</div>

<!-- Drawer -->
<ExtensionDetailDrawer
	extension={drawerExt}
	onclose={() => (drawerExt = null)}
	oninstall={handleInstall}
	onuninstall={handleUninstall}
	installing={installingId === drawerExt?.name}
	uninstalling={uninstallingId === drawerExt?.name}
/>

<style>
	.ext-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	/* Header */
	.ext-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 18px 24px;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
		flex-wrap: wrap;
	}

	.ext-header-left {
		display: flex;
		align-items: baseline;
		gap: 12px;
	}

	.ext-title {
		font-size: 1.125rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--text-primary);
	}

	.ext-header-stats {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.ext-stat-val {
		font-weight: 600;
		color: var(--text-secondary);
		font-family: var(--font-mono);
	}

	.ext-stat.muted { color: var(--text-muted); }
	.ext-stat-sep { color: var(--text-muted); }

	.ext-header-right {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.ext-search-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}

	.ext-search-icon {
		position: absolute;
		left: 10px;
		color: var(--text-muted);
		pointer-events: none;
	}

	.ext-search {
		padding-left: 30px;
		width: 220px;
		font-size: 0.8125rem;
	}

	/* Body */
	.ext-body {
		display: flex;
		flex: 1;
		overflow: hidden;
	}

	/* Category sidebar */
	.ext-sidebar {
		width: 180px;
		flex-shrink: 0;
		background: var(--surface);
		border-right: 1px solid var(--border);
		overflow-y: auto;
		padding: 10px 8px;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.ext-cat-btn {
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		padding: 6px 10px;
		background: none;
		border: none;
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.8125rem;
		color: var(--text-secondary);
		transition: background 80ms, color 80ms;
		text-align: left;
		text-transform: capitalize;
	}

	.ext-cat-btn:hover { background: var(--surface-subtle); color: var(--text-primary); }
	.ext-cat-btn.active { background: var(--brand-subtle); color: var(--brand); font-weight: 500; }

	.ext-cat-label { flex: 1; }

	.ext-cat-count {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 5px;
		color: var(--text-muted);
		line-height: 1.6;
		min-width: 18px;
		text-align: center;
	}

	.ext-cat-btn.active .ext-cat-count {
		background: color-mix(in srgb, var(--brand) 15%, transparent);
		border-color: color-mix(in srgb, var(--brand) 25%, transparent);
		color: var(--brand);
	}

	/* Main content */
	.ext-main {
		flex: 1;
		overflow-y: auto;
		padding: 20px 24px;
	}

	.ext-grid-wrap { display: flex; flex-direction: column; gap: 14px; }

	.ext-results-label {
		font-size: 0.8125rem;
		color: var(--text-muted);
		margin: 0;
	}

	.ext-results-label strong { color: var(--text-secondary); }

	/* Empty/no-results */
	.ext-no-results {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		min-height: 300px;
	}

	.ext-nr-inner {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		text-align: center;
	}

	.ext-nr-icon {
		font-size: 2rem;
		color: var(--text-muted);
		opacity: 0.4;
		font-family: var(--font-mono);
	}

	.ext-nr-title {
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
	}

	.ext-nr-desc {
		font-size: 0.8125rem;
		color: var(--text-muted);
		max-width: 320px;
		line-height: 1.5;
		margin: 0;
	}

	.ext-nr-desc strong { color: var(--text-secondary); }

	.ext-clear-btn {
		margin-top: 4px;
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		font-size: 0.8125rem;
		color: var(--brand);
		transition: opacity 100ms;
	}
	.ext-clear-btn:hover { opacity: 0.7; }

	/* Responsive */
	@media (max-width: 768px) {
		.ext-sidebar {
			display: none;
		}
		.ext-search { width: 160px; }
	}
</style>
