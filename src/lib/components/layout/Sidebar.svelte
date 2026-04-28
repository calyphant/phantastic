<!-- src/lib/components/layout/Sidebar.svelte -->
<script lang="ts">
	import { page } from '$app/state';
	import WorkspaceSwitcher from './WorkspaceSwitcher.svelte';
	import NotificationBell from './NotificationBell.svelte';
	import UserMenu from './UserMenu.svelte';
	import ThemeToggle from './ThemeToggle.svelte';

	interface Props {
		collapsed: boolean;
		ontoggle: () => void;
	}

	let { collapsed, ontoggle }: Props = $props();

	// (isActive logic was inlined)

	const navItems = [
		{
			href: '/dashboard',
			label: 'Dashboard',
			icon: `<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>`,
		},
		{
			href: '/connections/new',
			label: 'New Connection',
			icon: `<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>`,
		},
	] as const;
</script>

<aside class="sidebar" class:collapsed aria-label="Primary navigation">
	<!-- ── Logo + Workspace ── -->
	<div class="sidebar-top">
		<div class="sidebar-logo" class:collapsed>
			<a href="/dashboard" class="logo-link" aria-label="Calyphant home">
				<svg width="24" height="24" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
					<rect width="28" height="28" rx="7" fill="var(--brand)"/>
					<path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
					<circle cx="14" cy="14" r="2.5" fill="white"/>
					<path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
				</svg>
				{#if !collapsed}
					<span class="logo-text">Calyphant</span>
				{/if}
			</a>
		</div>

		<div class="sidebar-ws" class:collapsed>
			<WorkspaceSwitcher {collapsed} />
		</div>
	</div>

	<!-- ── Collapse toggle ── -->
	<button
		class="collapse-btn"
		class:collapsed
		onclick={ontoggle}
		aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
		title={collapsed ? 'Expand' : 'Collapse'}
	>
		<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			{#if collapsed}
				<polyline points="9 18 15 12 9 6"/>
			{:else}
				<polyline points="15 18 9 12 15 6"/>
			{/if}
		</svg>
	</button>

	<!-- ── Nav section ── -->
	<nav class="sidebar-nav" aria-label="Main navigation">
		<div class="nav-section-label" class:sr-only={collapsed}>Menu</div>

		{#each navItems as item (item.href)}
			<a
				href={item.href}
				class="nav-item"
				class:nav-item-active={item.href === '/dashboard' ? (page.url.pathname === '/dashboard' || page.url.pathname === '/') : page.url.pathname.startsWith(item.href)}
				class:nav-icon-only={collapsed}
				aria-label={collapsed ? item.label : undefined}
				title={collapsed ? item.label : undefined}
				aria-current={(item.href === '/dashboard' ? (page.url.pathname === '/dashboard' || page.url.pathname === '/') : page.url.pathname.startsWith(item.href)) ? 'page' : undefined}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="nav-icon">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html item.icon}
				</svg>
				{#if !collapsed}
					<span>{item.label}</span>
				{/if}
			</a>
		{/each}
	</nav>

	<!-- ── Spacer ── -->
	<div class="sidebar-spacer"></div>

	<!-- ── Bottom items ── -->
	<div class="sidebar-bottom">
		<!-- Notifications -->
		<div class:nav-icon-only={collapsed}>
			<NotificationBell {collapsed} />
		</div>

		<!-- Settings -->
		<a
			href="/settings/profile"
			class="nav-item"
			class:nav-item-active={page.url.pathname.startsWith('/settings')}
			class:nav-icon-only={collapsed}
			aria-label={collapsed ? 'Settings' : undefined}
			title={collapsed ? 'Settings' : undefined}
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="nav-icon">
				<circle cx="12" cy="12" r="3"/>
				<path d="M19.07 4.93l-1.41 1.41M5.34 18.66l-1.41 1.41M22 12h-2M4 12H2M19.07 19.07l-1.41-1.41M5.34 5.34L3.93 3.93M12 2v2M12 20v2"/>
			</svg>
			{#if !collapsed}
				<span>Settings</span>
			{/if}
		</a>

		<!-- Billing / Upgrade -->
		<a
			href="/settings/billing"
			class="nav-item upgrade-link"
			class:nav-item-active={page.url.pathname.startsWith('/settings/billing')}
			class:nav-icon-only={collapsed}
			aria-label={collapsed ? 'Billing' : undefined}
			title={collapsed ? 'Billing' : undefined}
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="nav-icon">
				<path d="M5 3l14 9-14 9V3z"/>
			</svg>
			{#if !collapsed}
				<span>Upgrade</span>
			{/if}
		</a>

		<div class="sidebar-divider"></div>

		<!-- Theme toggle -->
		<div class="theme-row" class:collapsed>
			{#if !collapsed}
				<span class="theme-label">Theme</span>
			{/if}
			<ThemeToggle />
		</div>

		<div class="sidebar-divider"></div>

		<!-- User -->
		<UserMenu {collapsed} />
	</div>
</aside>

<style>
	.sidebar {
		width: var(--sidebar-w);
		height: 100%;
		display: flex;
		flex-direction: column;
		background: var(--surface);
		border-right: 1px solid var(--border);
		overflow: hidden;
		transition: width var(--duration-slow) var(--ease-out);
		position: relative;
		flex-shrink: 0;
	}

	.sidebar.collapsed {
		width: var(--sidebar-w-collapsed);
	}

	/* ── Top section ── */
	.sidebar-top {
		padding: 16px 10px 8px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		flex-shrink: 0;
	}

	.sidebar-logo {
		display: flex;
		align-items: center;
	}

	.logo-link {
		display: flex;
		align-items: center;
		gap: 9px;
		text-decoration: none;
		padding: 4px 2px;
		border-radius: var(--radius-sm);
	}

	.logo-text {
		font-family: var(--font-mono);
		font-size: 0.9375rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--text-primary);
		white-space: nowrap;
	}

	.sidebar-ws {
		overflow: hidden;
	}

	/* ── Collapse toggle ── */
	.collapse-btn {
		position: absolute;
		top: 18px;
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

	.sidebar:hover .collapse-btn { opacity: 1; }
	.collapse-btn:hover { color: var(--text-primary); background: var(--surface-subtle); }
	.collapse-btn.collapsed { opacity: 1; right: -11px; }

	/* ── Nav ── */
	.sidebar-nav {
		padding: 4px 10px;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	:global(.nav-icon-only) {
		padding: 8px !important;
		justify-content: center !important;
		width: 36px !important;
	}

	.nav-icon { flex-shrink: 0; }

	/* ── Bottom ── */
	.sidebar-spacer { flex: 1; }

	.sidebar-bottom {
		padding: 8px 10px 14px;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.sidebar-divider {
		height: 1px;
		background: var(--border);
		margin: 6px 0;
	}

	.theme-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 4px 8px;
	}

	.theme-row.collapsed {
		justify-content: center;
		padding: 4px;
	}

	.theme-label {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.upgrade-link {
		color: var(--dv-relation) !important;
	}

	.upgrade-link:hover {
		background: var(--brand-subtle) !important;
	}
</style>
