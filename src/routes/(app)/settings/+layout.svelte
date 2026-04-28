<!-- src/routes/(app)/settings/+layout.svelte -->
<script lang="ts">
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import { auth } from '$lib/stores/auth.svelte';

	let { children }: { children: Snippet } = $props();

	const navItems = [
		{
			href: '/settings/profile',
			label: 'Profile',
			icon: `<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>`,
		},
		{
			href: '/settings/preferences',
			label: 'Preferences',
			icon: `<circle cx="12" cy="12" r="3"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M4.93 4.93a10 10 0 0 0 0 14.14"/>`,
		},
		{
			href: '/settings/api-keys',
			label: 'API Keys',
			icon: `<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>`,
		},
		{
			href: '/settings/billing',
			label: 'Billing',
			icon: `<rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/>`,
		},
		{
			href: '/settings/team',
			label: 'Team',
			icon: `<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>`,
		},
	];

	const isActive = (href: string) => page.url.pathname === href || page.url.pathname.startsWith(href + '/');
</script>

<div class="settings-shell">
	<!-- Sidebar nav -->
	<nav class="settings-nav" aria-label="Settings navigation">
		<div class="settings-nav-header">
			<h1 class="settings-nav-title">Settings</h1>
			{#if auth.user}
				<div class="settings-user-mini">
					<div class="settings-user-avatar" aria-hidden="true">
						{auth.user.full_name?.[0]?.toUpperCase() ?? auth.user.email[0].toUpperCase()}
					</div>
					<div class="settings-user-info">
						<span class="settings-user-name">{auth.user.full_name ?? 'User'}</span>
						<span class="settings-user-email">{auth.user.email}</span>
					</div>
				</div>
			{/if}
		</div>

		<div class="settings-nav-items">
			{#each navItems as item (item.href)}
				<a
					href={item.href}
					class="settings-nav-item"
					class:active={isActive(item.href)}
					aria-current={isActive(item.href) ? 'page' : undefined}
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="1.8"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<!-- eslint-disable-next-line svelte/no-at-html-tags -->
						{@html item.icon}
					</svg>
					{item.label}
				</a>
			{/each}
		</div>
	</nav>

	<!-- Main content -->
	<main class="settings-main">
		{@render children()}
	</main>
</div>

<style>
	.settings-shell {
		display: grid;
		grid-template-columns: 220px 1fr;
		height: 100%;
		overflow: hidden;
	}

	/* ── Sidebar ── */
	.settings-nav {
		background: var(--surface);
		border-right: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		overflow-y: auto;
		height: 100%;
	}

	.settings-nav-header {
		padding: 20px 16px 14px;
		border-bottom: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.settings-nav-title {
		font-size: 0.9375rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--text-primary);
	}

	.settings-user-mini {
		display: flex;
		align-items: center;
		gap: 9px;
	}

	.settings-user-avatar {
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: var(--brand-subtle);
		color: var(--brand);
		border: 1px solid color-mix(in srgb, var(--brand) 25%, transparent);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.8125rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.settings-user-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.settings-user-name {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.settings-user-email {
		font-size: 0.625rem;
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.settings-nav-items {
		padding: 10px 8px;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.settings-nav-item {
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 8px 10px;
		border-radius: var(--radius-md);
		font-size: 0.8125rem;
		font-weight: 400;
		color: var(--text-secondary);
		text-decoration: none;
		transition: background 80ms, color 80ms;
	}

	.settings-nav-item:hover {
		background: var(--surface-subtle);
		color: var(--text-primary);
		text-decoration: none;
	}

	.settings-nav-item.active {
		background: var(--brand-subtle);
		color: var(--brand);
		font-weight: 500;
	}

	/* ── Main content ── */
	.settings-main {
		overflow-y: auto;
		height: 100%;
		background: var(--bg);
	}

	/* Responsive */
	@media (max-width: 768px) {
		.settings-shell {
			grid-template-columns: 1fr;
		}
		.settings-nav {
			display: none;
		}
	}
</style>
