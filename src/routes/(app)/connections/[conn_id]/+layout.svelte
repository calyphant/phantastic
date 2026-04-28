<!-- src/routes/(app)/connections/[conn_id]/+layout.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';

	import { getConnection } from '$lib/api/connections';
	import { getSchemaSnapshot } from '$lib/api/schema';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	import SidebarItem from '$lib/components/layout/SidebarItem.svelte';
	import SchemaTree from '$lib/components/schema/SchemaTree.svelte';
	import ConnectionStatus from '$lib/components/connection/ConnectionStatus.svelte';
	import SleepingDbBanner from '$lib/components/connection/SleepingDbBanner.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';

	interface Props {
		children: Snippet;
		data: { conn_id: string };
	}

	let { children, data }: Props = $props();

	const connId = $derived(data.conn_id);

	// ── Sidebar collapse (persisted) ─────────────────────────────────
	const COLLAPSE_KEY = 'calyph:conn_sidebar_collapsed';

	function loadCollapsed(): boolean {
		if (typeof localStorage === 'undefined') return false;
		return localStorage.getItem(COLLAPSE_KEY) === 'true';
	}

	let sidebarCollapsed = $state(loadCollapsed());
	let mobileSidebarOpen = $state(false);

	function toggleSidebar() {
		sidebarCollapsed = !sidebarCollapsed;
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(COLLAPSE_KEY, String(sidebarCollapsed));
		}
	}

	// ── Active route detection ────────────────────────────────────────
	// (isActive logic was inlined)

	// ── Connection loading ────────────────────────────────────────────
	let connLoading = $state(true);
	let isSleeping  = $state(false);

	onMount(async () => {
		// Load connection metadata
		try {
			const conn = await getConnection(connId);
			workspace.setConnection(conn);
			isSleeping = conn.status === 'inactive' && conn.cloud_provider !== 'local';
		} catch {
			toasts.error('Could not load connection');
		} finally {
			connLoading = false;
		}

		// Load schema tree
		if (!workspace.schema.snapshot) {
			workspace.setSchemaLoading(true);
			try {
				const snapshot = await getSchemaSnapshot(connId);
				workspace.setSchemaSnapshot(snapshot);
			} catch {
				workspace.setSchemaError('Could not load schema');
			}
		}
	});

	// ── Nav items ─────────────────────────────────────────────────────
	const navItems = [
		{
			segment: 'overview',
			label: 'Overview',
			icon: `<rect x="3" y="3" width="7" height="4" rx="1"/><rect x="14" y="3" width="7" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="17" width="18" height="4" rx="1"/>`,
		},
		{
			segment: 'tables',
			label: 'Tables',
			icon: `<path d="M3 3h18v18H3z"/><path d="M3 9h18M3 15h18M9 3v18"/>`,
		},
		{
			segment: 'schema',
			label: 'Schema',
			icon: `<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="9" y="15" width="6" height="6" rx="1"/><line x1="6" y1="9" x2="6" y2="12"/><line x1="18" y1="9" x2="18" y2="12"/><line x1="6" y1="12" x2="12" y2="15"/><line x1="18" y1="12" x2="12" y2="15"/>`,
		},
		{
			segment: 'query',
			label: 'Query',
			icon: `<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>`,
		},
		{
			segment: 'migrations',
			label: 'Migrations',
			icon: `<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>`,
		},
		{
			segment: 'diff',
			label: 'Diff',
			icon: `<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>`,
		},
		{
			segment: 'backups',
			label: 'Backups',
			icon: `<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0-3.33-3.33a2 2 0 0 0-2.83 0L12 15"/><path d="m2 16 3.33-3.33a2 2 0 0 1 2.83 0L10 14"/>`,
		},
		{
			segment: 'extensions',
			label: 'Extensions',
			icon: `<path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><path d="M7 7h.01"/>`,
		},
		{
			segment: 'monitoring',
			label: 'Monitoring',
			icon: `<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>`,
		},
	] as const;
</script>

<!-- Mobile overlay backdrop -->
{#if mobileSidebarOpen}
	<div
		class="mobile-backdrop"
		onclick={() => (mobileSidebarOpen = false)}
		aria-hidden="true"
	></div>
{/if}

<div class="conn-shell" class:sidebar-collapsed={sidebarCollapsed}>

	<!-- ── Secondary sidebar ── -->
	<aside
		class="conn-sidebar"
		class:collapsed={sidebarCollapsed}
		class:mobile-open={mobileSidebarOpen}
		aria-label="Connection navigation"
	>
		<!-- Connection header -->
		<div class="conn-sidebar-header" class:collapsed={sidebarCollapsed}>
			{#if connLoading}
				<div class="conn-header-loading">
					<Skeleton width="28px" height="28px" radius="6px" />
					{#if !sidebarCollapsed}
						<div class="sk-col">
							<Skeleton width="70%" height="13px" />
							<Skeleton width="50%" height="10px" />
						</div>
					{/if}
				</div>
			{:else if workspace.connection}
				<div class="conn-header-info" class:collapsed={sidebarCollapsed}>
					<span class="conn-header-icon" aria-hidden="true">
						<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2"
							stroke-linecap="round" stroke-linejoin="round">
							<ellipse cx="12" cy="5" rx="9" ry="3"/>
							<path d="M3 5v14a9 3 0 0 0 18 0V5"/>
							<path d="M3 12a9 3 0 0 0 18 0"/>
						</svg>
					</span>
					{#if !sidebarCollapsed}
						<div class="conn-header-text">
							<span class="conn-header-name">{workspace.connection.name}</span>
							<span class="conn-header-host">
								{workspace.connection.host}/{workspace.connection.database}
							</span>
						</div>
						<ConnectionStatus status={workspace.connection.status} size="sm" />
					{/if}
				</div>
			{/if}
		</div>

		<!-- Sleeping banner (only when expanded) -->
		{#if isSleeping && !sidebarCollapsed}
			<div class="conn-sidebar-banner">
				<SleepingDbBanner
					connectionId={connId}
					onawake={() => (isSleeping = false)}
				/>
			</div>
		{/if}

		<!-- Nav items -->
		<nav class="conn-nav" aria-label="Connection sections">
			{#each navItems as item (item.segment)}
				<SidebarItem
					href="/connections/{connId}/{item.segment}"
					label={item.label}
					active={page.url.pathname.startsWith(`/connections/${connId}/${item.segment}`)}
					collapsed={sidebarCollapsed}
				>
					{#snippet icon()}
						<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="1.8"
							stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<!-- eslint-disable-next-line svelte/no-at-html-tags -->
							{@html item.icon}
						</svg>
					{/snippet}
				</SidebarItem>
			{/each}
		</nav>

		<!-- Schema tree (hidden when collapsed) -->
		{#if !sidebarCollapsed}
			<div class="conn-schema-tree">
				<div class="tree-divider">
					<span>Schema</span>
				</div>
				<div class="tree-wrap">
					<SchemaTree connectionId={connId} />
				</div>
			</div>
		{/if}

		<!-- Collapse toggle -->
		<button
			class="collapse-toggle"
			class:collapsed={sidebarCollapsed}
			onclick={toggleSidebar}
			aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
			title={sidebarCollapsed ? 'Expand' : 'Collapse'}
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				{#if sidebarCollapsed}
					<polyline points="9 18 15 12 9 6"/>
				{:else}
					<polyline points="15 18 9 12 15 6"/>
				{/if}
			</svg>
		</button>
	</aside>

	<!-- ── Main content ── -->
	<div class="conn-main">
		<!-- Mobile: hamburger to open sidebar -->
		<div class="mobile-topbar">
			<button
				class="mobile-hamburger"
				onclick={() => (mobileSidebarOpen = true)}
				aria-label="Open connection navigation"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="3" y1="6" x2="21" y2="6"/>
					<line x1="3" y1="12" x2="21" y2="12"/>
					<line x1="3" y1="18" x2="21" y2="18"/>
				</svg>
			</button>
			<span class="mobile-conn-name">{workspace.connection?.name ?? '…'}</span>
		</div>

		{@render children()}
	</div>
</div>

<style>
	/* ── Shell grid ── */
	.conn-shell {
		display: grid;
		grid-template-columns: 240px 1fr;
		height: 100%;
		overflow: hidden;
		transition: grid-template-columns var(--duration-slow) var(--ease-out);
	}

	.conn-shell.sidebar-collapsed {
		grid-template-columns: 48px 1fr;
	}

	/* ── Sidebar ── */
	.conn-sidebar {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--surface);
		border-right: 1px solid var(--border);
		overflow: hidden;
		position: relative;
		transition: width var(--duration-slow) var(--ease-out);
	}

	.conn-sidebar-header {
		padding: 12px 8px 8px;
		flex-shrink: 0;
		border-bottom: 1px solid var(--border);
	}

	.conn-sidebar-header.collapsed {
		padding: 12px 6px 8px;
	}

	.conn-header-loading {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 4px 2px;
	}

	.sk-col {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.conn-header-info {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 4px 2px;
	}

	.conn-header-info.collapsed {
		justify-content: center;
		padding: 4px 0;
	}

	.conn-header-icon {
		flex-shrink: 0;
		width: 28px;
		height: 28px;
		border-radius: var(--radius-md);
		background: var(--brand-subtle);
		color: var(--brand);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.conn-header-text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.conn-header-name {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.conn-header-host {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* ── Banner ── */
	.conn-sidebar-banner {
		padding: 8px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	/* ── Nav ── */
	.conn-nav {
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 8px 6px;
		flex-shrink: 0;
		border-bottom: 1px solid var(--border);
	}

	/* ── Schema tree section ── */
	.conn-schema-tree {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow: hidden;
	}

	.tree-divider {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px 4px;
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: var(--text-muted);
		flex-shrink: 0;
	}

	.tree-divider::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--border);
	}

	.tree-wrap {
		flex: 1;
		min-height: 0;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	/* ── Collapse toggle ── */
	.collapse-toggle {
		position: absolute;
		top: 14px;
		right: -11px;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--surface);
		border: 1px solid var(--border);
		box-shadow: var(--shadow-sm);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--text-muted);
		z-index: 10;
		transition: color 120ms ease, background 120ms ease, opacity 120ms ease;
		opacity: 0;
	}

	.conn-sidebar:hover .collapse-toggle { opacity: 1; }
	.collapse-toggle.collapsed { opacity: 1; }
	.collapse-toggle:hover { color: var(--text-primary); background: var(--surface-subtle); }

	/* ── Main content ── */
	.conn-main {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		min-width: 0;
	}

	/* ── Mobile topbar (hidden on desktop) ── */
	.mobile-topbar {
		display: none;
		align-items: center;
		gap: 10px;
		padding: 10px 16px;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		flex-shrink: 0;
	}

	.mobile-hamburger {
		background: none;
		border: none;
		padding: 4px;
		cursor: pointer;
		color: var(--text-secondary);
		border-radius: var(--radius-sm);
		display: flex;
		transition: color 100ms ease, background 100ms ease;
	}

	.mobile-hamburger:hover { color: var(--text-primary); background: var(--surface-subtle); }

	.mobile-conn-name {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.mobile-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		z-index: 40;
		backdrop-filter: blur(2px);
	}

	/* ── Responsive ── */
	@media (max-width: 768px) {
		.conn-shell {
			grid-template-columns: 1fr !important;
		}

		.conn-sidebar {
			position: fixed;
			top: 0;
			left: 0;
			bottom: 0;
			width: 260px;
			z-index: 50;
			transform: translateX(-100%);
			transition: transform var(--duration-slow) var(--ease-out);
			box-shadow: var(--shadow-xl);
		}

		.conn-sidebar.mobile-open {
			transform: translateX(0);
		}

		.collapse-toggle { display: none; }

		.mobile-topbar { display: flex; }
	}

	@media (min-width: 769px) {
		.mobile-topbar { display: none; }
	}
</style>