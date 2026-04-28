<!-- src/routes/(app)/+layout.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';

	import { auth } from '$lib/stores/auth.svelte';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { realtime } from '$lib/stores/realtime.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { listWorkspaces } from '$lib/api/teams';

	import AppShell from '$lib/components/layout/AppShell.svelte';

	let { children }: { children: Snippet } = $props();

	let ready = $state(false);

	onMount(async () => {
		// Restore session (validates/refreshes stored tokens)
		await auth.restore();

		if (!auth.isLoggedIn) {
			const redirect = page.url.pathname + page.url.search;
			// Mark ready BEFORE navigating so the boot loader unmounts cleanly
			// and doesn't leave a dangling spinner on the login page.
			ready = true;
			await goto(`/login?redirect=${encodeURIComponent(redirect)}`);
			return;
		}

		// Load workspaces for the workspace switcher
		try {
			const res = await listWorkspaces();
			workspace.setWorkspaces(res.workspaces);
		} catch {
			toasts.error('Could not load workspaces', { description: 'Please try refreshing.' });
		}

		ready = true;
	});

	// Track the last workspace ID we actually connected to.
	// This prevents the $effect from re-opening the WebSocket on every
	// reactive update that happens to touch workspace.active (e.g. schema
	// snapshot updates, member list changes, etc.).
	// Without this guard, every reactive re-run called realtime.connect()
	// which internally calls disconnect() first — causing a new socket
	// to be opened on every state change.
	let lastConnectedWorkspaceId: string | null = null;

	$effect(() => {
		const id = workspace.active?.id ?? null;
		if (id && id !== lastConnectedWorkspaceId) {
			lastConnectedWorkspaceId = id;
			realtime.connect(id);
		}
	});
</script>

{#if !ready}
	<!-- Full-screen loading state while session restores -->
	<div class="boot-loader" aria-label="Loading" aria-live="polite">
		<div class="boot-inner">
			<svg width="32" height="32" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" class="boot-logo">
				<rect width="28" height="28" rx="7" fill="var(--brand)"/>
				<path d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667" stroke="white" stroke-width="2" stroke-linecap="round"/>
				<circle cx="14" cy="14" r="2.5" fill="white"/>
				<path d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333" stroke="white" stroke-width="2" stroke-linecap="round"/>
			</svg>
			<div class="boot-dots" aria-hidden="true">
				<span></span><span></span><span></span>
			</div>
		</div>
	</div>
{:else}
	<AppShell>
		{@render children()}
	</AppShell>
{/if}

<style>
	/* ── Boot loader ── */
	.boot-loader {
		position: fixed;
		inset: 0;
		background: var(--bg);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 9999;
	}

	.boot-inner {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 24px;
		animation: fade-in 300ms var(--ease-out);
	}

	.boot-logo {
		animation: pulse-ring 2s ease-out infinite;
		border-radius: 7px;
	}

	.boot-dots {
		display: flex;
		gap: 6px;
	}

	.boot-dots span {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--brand);
		animation: bounce-dot 1.2s ease-in-out infinite;
	}

	.boot-dots span:nth-child(2) { animation-delay: 0.15s; }
	.boot-dots span:nth-child(3) { animation-delay: 0.30s; }

	@keyframes bounce-dot {
		0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
		40%            { transform: scale(1);   opacity: 1; }
	}
</style>