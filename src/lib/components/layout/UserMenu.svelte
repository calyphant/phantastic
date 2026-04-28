<!-- src/lib/components/layout/UserMenu.svelte -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { auth } from '$lib/stores/auth.svelte';

	interface Props {
		collapsed?: boolean;
	}
	let { collapsed = false }: Props = $props();

	let open = $state(false);

	function getInitials(name: string | null | undefined): string {
		if (!name) return '?';
		return name.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('');
	}

	async function handleLogout() {
		open = false;
		auth.logout();
		await goto('/login');
	}

	function handleOutside(e: MouseEvent) {
		const target = e.target as HTMLElement;
		if (!target.closest('.user-menu')) open = false;
	}

	const user = $derived(auth.user);
	const initials = $derived(getInitials(user?.full_name ?? user?.email));
</script>

<svelte:window onclick={handleOutside} />

<div class="user-menu" class:collapsed>
	<button
		class="user-trigger"
		class:collapsed
		onclick={() => (open = !open)}
		aria-expanded={open}
		aria-haspopup="menu"
		title={collapsed ? (user?.full_name ?? user?.email ?? 'Account') : undefined}
	>
		<!-- Avatar -->
		{#if user?.avatar_url}
			<img src={user.avatar_url} alt={user.full_name ?? 'User'} class="user-avatar-img" />
		{:else}
			<span class="user-avatar-initials" aria-hidden="true">{initials}</span>
		{/if}

		{#if !collapsed}
			<span class="user-info">
				<span class="user-name">{user?.full_name ?? user?.email ?? 'Account'}</span>
				{#if user?.full_name}
					<span class="user-email">{user.email}</span>
				{/if}
			</span>
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="user-chevron" class:open aria-hidden="true">
				<polyline points="6 9 12 15 18 9"/>
			</svg>
		{/if}
	</button>

	{#if open}
		<div class="user-dropdown" role="menu">
			<!-- Header -->
			<div class="user-dropdown-header">
				{#if user?.avatar_url}
					<img src={user.avatar_url} alt="" class="user-dropdown-avatar-img" />
				{:else}
					<span class="user-dropdown-avatar">{initials}</span>
				{/if}
				<div class="user-dropdown-info">
					<span class="user-dropdown-name">{user?.full_name ?? 'Account'}</span>
					<span class="user-dropdown-email">{user?.email}</span>
				</div>
			</div>

			<div class="user-dropdown-divider"></div>

			<a href="/settings/profile" class="user-menu-item" role="menuitem" onclick={() => (open = false)}>
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
				Profile
			</a>
			<a href="/settings/preferences" class="user-menu-item" role="menuitem" onclick={() => (open = false)}>
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.07 4.93l-1.41 1.41M5.34 18.66l-1.41 1.41M22 12h-2M4 12H2M19.07 19.07l-1.41-1.41M5.34 5.34L3.93 3.93M12 2v2M12 20v2"/></svg>
				Preferences
			</a>
			<a href="/settings/api-keys" class="user-menu-item" role="menuitem" onclick={() => (open = false)}>
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>
				API Keys
			</a>

			<div class="user-dropdown-divider"></div>

			<a href="/settings/billing" class="user-menu-item" role="menuitem" onclick={() => (open = false)}>
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
				Billing
				{#if user?.tier === 'free'}
					<span class="upgrade-pill">Upgrade</span>
				{/if}
			</a>

			<div class="user-dropdown-divider"></div>

			<button class="user-menu-item danger" role="menuitem" onclick={handleLogout}>
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
				Sign out
			</button>
		</div>
	{/if}
</div>

<style>
	.user-menu {
		position: relative;
	}

	.user-trigger {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 6px 8px;
		border-radius: var(--radius-md);
		background: none;
		border: none;
		cursor: pointer;
		transition: background 120ms ease;
		min-width: 0;
		text-align: left;
	}

	.user-trigger:hover { background: var(--surface-subtle); }

	.user-trigger.collapsed {
		padding: 6px;
		justify-content: center;
		width: 36px;
	}

	.user-avatar-img,
	.user-avatar-initials {
		flex-shrink: 0;
		width: 26px;
		height: 26px;
		border-radius: 50%;
	}

	.user-avatar-img { object-fit: cover; }

	.user-avatar-initials {
		background: linear-gradient(135deg, var(--brand) 0%, var(--pulse) 100%);
		color: white;
		font-size: 0.625rem;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.user-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.user-name {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.user-email {
		font-size: 0.6875rem;
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.user-chevron {
		flex-shrink: 0;
		color: var(--text-muted);
		transition: transform 200ms var(--ease-out);
	}
	.user-chevron.open { transform: rotate(180deg); }

	/* Dropdown */
	.user-dropdown {
		position: absolute;
		bottom: calc(100% + 6px);
		left: 0;
		min-width: 220px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-lg);
		z-index: var(--z-dropdown);
		overflow: hidden;
		animation: fade-in-up 150ms var(--ease-out);
	}

	.collapsed .user-dropdown {
		left: 44px;
		bottom: 0;
	}

	.user-dropdown-header {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 12px 14px;
	}

	.user-dropdown-avatar-img,
	.user-dropdown-avatar {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		flex-shrink: 0;
	}

	.user-dropdown-avatar-img { object-fit: cover; }

	.user-dropdown-avatar {
		background: linear-gradient(135deg, var(--brand) 0%, var(--pulse) 100%);
		color: white;
		font-size: 0.75rem;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.user-dropdown-info {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.user-dropdown-name {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.user-dropdown-email {
		font-size: 0.6875rem;
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.user-dropdown-divider {
		height: 1px;
		background: var(--border);
		margin: 3px 0;
	}

	.user-menu-item {
		display: flex;
		align-items: center;
		gap: 9px;
		width: 100%;
		padding: 7px 14px;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 0.8125rem;
		color: var(--text-secondary);
		text-align: left;
		text-decoration: none;
		transition: background 100ms ease, color 100ms ease;
	}

	.user-menu-item:hover {
		background: var(--surface-subtle);
		color: var(--text-primary);
		text-decoration: none;
	}

	.user-menu-item.danger { color: var(--error); padding-bottom: 10px; }
	.user-menu-item.danger:hover { background: var(--error-subtle); }

	.upgrade-pill {
		margin-left: auto;
		font-size: 0.5625rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		background: var(--brand);
		color: white;
		padding: 2px 6px;
		border-radius: 999px;
	}
</style>
