<!-- src/lib/components/layout/TopBar.svelte -->
<script lang="ts">
	import { commandPalette } from '$lib/stores/command-palette.svelte';

	import { formatShortcut } from '$lib/utils/keyboard';
	import { page } from '$app/state';

	interface Props {
		onmobileopen: () => void;
	}

	let { onmobileopen }: Props = $props();

	// Derive page title from route
	const title = $derived(() => {
		const path = page.url.pathname;
		if (path === '/dashboard' || path === '/') return 'Dashboard';
		if (path.startsWith('/settings/profile')) return 'Profile';
		if (path.startsWith('/settings/preferences')) return 'Preferences';
		if (path.startsWith('/settings/api-keys')) return 'API Keys';
		if (path.startsWith('/settings/billing')) return 'Billing';
		if (path.startsWith('/settings/team')) return 'Team';
		if (path.startsWith('/settings')) return 'Settings';
		if (path.startsWith('/notifications')) return 'Notifications';
		if (path.startsWith('/connections/new')) return 'New Connection';
		return '';
	});

	const cmdHint = formatShortcut('mod+k');
</script>

<header class="topbar">
	<!-- Mobile hamburger -->
	<button
		class="topbar-hamburger"
		onclick={onmobileopen}
		aria-label="Open navigation"
	>
		<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<line x1="3" y1="6" x2="21" y2="6"/>
			<line x1="3" y1="12" x2="21" y2="12"/>
			<line x1="3" y1="18" x2="21" y2="18"/>
		</svg>
	</button>

	<!-- Page title (desktop) -->
	{#if title()}
		<h1 class="topbar-title">{title()}</h1>
	{/if}

	<div class="topbar-spacer"></div>

	<!-- Command palette trigger -->
	<button
		class="topbar-search"
		onclick={() => commandPalette.open()}
		aria-label="Open command palette"
	>
		<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
		</svg>
		<span class="topbar-search-text">Search commands…</span>
		<kbd class="topbar-search-kbd">{cmdHint}</kbd>
	</button>
</header>

<style>
	.topbar {
		height: var(--topbar-h);
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		display: flex;
		align-items: center;
		padding: 0 20px;
		gap: 12px;
		flex-shrink: 0;
	}

	.topbar-hamburger {
		display: none;
		background: none;
		border: none;
		padding: 6px;
		cursor: pointer;
		color: var(--text-secondary);
		border-radius: var(--radius-md);
		transition: color 120ms ease, background 120ms ease;
	}

	.topbar-hamburger:hover {
		color: var(--text-primary);
		background: var(--surface-subtle);
	}

	.topbar-title {
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
		letter-spacing: -0.02em;
	}

	.topbar-spacer { flex: 1; }

	.topbar-search {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 12px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		color: var(--text-muted);
		font-size: 0.8125rem;
		transition: border-color 120ms ease, box-shadow 120ms ease;
		min-width: 220px;
	}

	.topbar-search:hover {
		border-color: var(--border-strong);
		color: var(--text-secondary);
	}

	.topbar-search-text {
		flex: 1;
		text-align: left;
	}

	.topbar-search-kbd {
		font-family: var(--font-mono);
		font-size: 0.625rem;
		color: var(--text-muted);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-xs);
		padding: 1px 5px;
	}

	@media (max-width: 768px) {
		.topbar-hamburger { display: flex; }
		.topbar-title { display: none; }
		.topbar-search {
			min-width: unset;
			flex: 1;
		}
		.topbar-search-text { display: none; }
	}

	@media (max-width: 480px) {
		.topbar-search-kbd { display: none; }
	}
</style>
