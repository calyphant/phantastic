<!-- src/lib/components/layout/NotificationBell.svelte -->
<script lang="ts">
	import { getUnreadCount } from '$lib/api/notifications';
	import { onMount } from 'svelte';

	interface Props {
		collapsed?: boolean;
	}
	let { collapsed = false }: Props = $props();

	let unread = $state(0);

	onMount(async () => {
		try {
			const res = await getUnreadCount();
			unread = res.unread;
		} catch {
			// silent — badge just won't show
		}
	});
</script>

<a
	href="/notifications"
	class="notif-btn"
	class:collapsed
	aria-label="Notifications{unread > 0 ? ` (${unread} unread)` : ''}"
	title={collapsed ? 'Notifications' : undefined}
>
	<span class="notif-icon-wrap">
		<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
			<path d="M13.73 21a2 2 0 0 1-3.46 0"/>
		</svg>
		{#if unread > 0}
			<span class="notif-badge" aria-hidden="true">
				{unread > 99 ? '99+' : unread}
			</span>
		{/if}
	</span>

	{#if !collapsed}
		<span class="notif-label">Notifications</span>
		{#if unread > 0}
			<span class="notif-count-pill">{unread > 99 ? '99+' : unread}</span>
		{/if}
	{/if}
</a>

<style>
	.notif-btn {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 8px;
		border-radius: var(--radius-md);
		color: var(--text-secondary);
		text-decoration: none;
		cursor: pointer;
		transition: background 120ms ease, color 120ms ease;
		font-size: 0.8125rem;
		width: 100%;
	}

	.notif-btn:hover {
		background: var(--surface-subtle);
		color: var(--text-primary);
		text-decoration: none;
	}

	.notif-btn.collapsed {
		padding: 6px;
		justify-content: center;
		width: 36px;
	}

	.notif-icon-wrap {
		position: relative;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
	}

	.notif-badge {
		position: absolute;
		top: -5px;
		right: -6px;
		min-width: 16px;
		height: 16px;
		padding: 0 3px;
		background: var(--error);
		color: white;
		font-size: 0.5625rem;
		font-weight: 700;
		border-radius: 999px;
		display: flex;
		align-items: center;
		justify-content: center;
		border: 1.5px solid var(--surface);
		line-height: 1;
	}

	.notif-label {
		flex: 1;
	}

	.notif-count-pill {
		margin-left: auto;
		background: var(--error-subtle);
		color: var(--error);
		font-size: 0.625rem;
		font-weight: 600;
		padding: 1px 6px;
		border-radius: 999px;
		border: 1px solid color-mix(in srgb, var(--error) 25%, transparent);
	}
</style>
