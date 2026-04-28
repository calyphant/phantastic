<!-- src/routes/(app)/notifications/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import {
		listNotifications,
		markNotificationRead,
		markAllNotificationsRead,
		deleteNotification,
		getUnreadCount,
		type Notification,
		type NotificationsParams,
	} from '$lib/api/notifications';
	import { toasts } from '$lib/stores/toasts.svelte';
	import NotificationList from '$lib/components/notifications/NotificationList.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';

	// ── State ─────────────────────────────────────────────────────────
	let notifications = $state<Notification[]>([]);
	let loading       = $state(true);
	let markingAll    = $state(false);
	let unreadCount   = $state(0);

	type Filter = 'all' | 'unread';
	let filter = $state<Filter>('all');

	const PAGE_SIZE = 25;
	let offset       = $state(0);
	let hasMore      = $state(false);
	let loadingMore  = $state(false);

	// ── Derived ────────────────────────────────────────────────────────
	const displayed = $derived(
		filter === 'unread'
			? notifications.filter(n => !n.read)
			: notifications
	);

	// ── Load ──────────────────────────────────────────────────────────
	async function load(reset = true) {
		if (reset) {
			loading = true;
			offset  = 0;
		}

		try {
			const params: NotificationsParams = {
				limit:  PAGE_SIZE,
				offset: reset ? 0 : offset,
			};

			const res = await listNotifications(params);

			if (reset) {
				notifications = res;
			} else {
				notifications = [...notifications, ...res];
			}

			hasMore = res.length === PAGE_SIZE;
			if (!reset) offset += res.length;
		} catch {
			toasts.error('Could not load notifications');
		} finally {
			loading     = false;
			loadingMore = false;
		}
	}

	async function loadMore() {
		loadingMore = true;
		offset      = notifications.length;
		await load(false);
	}

	async function loadUnreadCount() {
		try {
			const res = await getUnreadCount();
			unreadCount = res.unread;
		} catch { /* silent */ }
	}

	// ── Actions ───────────────────────────────────────────────────────
	async function handleRead(id: string) {
		try {
			await markNotificationRead(id);
			notifications = notifications.map(n => n.id === id ? { ...n, read: true } : n);
			unreadCount   = Math.max(0, unreadCount - 1);
		} catch {
			toasts.error('Could not mark as read');
		}
	}

	async function handleDelete(id: string) {
		try {
			await deleteNotification(id);
			const wasUnread = notifications.find(n => n.id === id)?.read === false;
			notifications   = notifications.filter(n => n.id !== id);
			if (wasUnread) unreadCount = Math.max(0, unreadCount - 1);
		} catch {
			toasts.error('Could not delete notification');
		}
	}

	async function handleMarkAllRead() {
		markingAll = true;
		try {
			await markAllNotificationsRead();
			notifications = notifications.map(n => ({ ...n, read: true }));
			unreadCount   = 0;
			toasts.success('All notifications marked as read');
		} catch {
			toasts.error('Could not mark all as read');
		} finally {
			markingAll = false;
		}
	}

	onMount(() => {
		load();
		loadUnreadCount();
	});
</script>

<svelte:head>
	<title>Notifications — Calyphant</title>
</svelte:head>

<div class="notif-page">
	<!-- ── Header ── -->
	<header class="notif-page-header">
		<div class="notif-page-header-left">
			<h1 class="notif-page-title">Notifications</h1>
			{#if unreadCount > 0}
				<Badge variant="brand">{unreadCount} unread</Badge>
			{/if}
		</div>

		<div class="notif-page-header-right">
			<!-- Filter tabs -->
			<div class="notif-filter-tabs" role="tablist" aria-label="Filter notifications">
				{#each ([
					['all',    'All'],
					['unread', 'Unread'],
				] as const) as [val, label] (val)}
					<button
						class="notif-filter-tab"
						class:active={filter === val}
						role="tab"
						aria-selected={filter === val}
						onclick={() => (filter = val)}
					>
						{label}
						{#if val === 'unread' && unreadCount > 0}
							<span class="notif-tab-badge">{unreadCount}</span>
						{/if}
					</button>
				{/each}
			</div>

			<!-- Actions -->
			{#if unreadCount > 0}
				<Button
					variant="ghost"
					size="sm"
					loading={markingAll}
					onclick={handleMarkAllRead}
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<polyline points="20 6 9 17 4 12"/>
					</svg>
					Mark all read
				</Button>
			{/if}

			<Button variant="ghost" size="sm" onclick={() => load()} aria-label="Refresh">
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="23 4 23 10 17 10"/>
					<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
				</svg>
			</Button>
		</div>
	</header>

	<!-- ── Content ── -->
	<main class="notif-page-content">
		{#if !loading && displayed.length === 0}
			<div class="notif-page-empty">
				{#if filter === 'unread'}
					<EmptyState
						title="No unread notifications"
						description="You're all caught up. Switch to 'All' to see past notifications."
					>
						{#snippet icon()}
							<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="1.5"
								stroke-linecap="round" stroke-linejoin="round">
								<polyline points="20 6 9 17 4 12"/>
							</svg>
						{/snippet}
						{#snippet action()}
							<Button variant="secondary" onclick={() => (filter = 'all')}>
								View all notifications
							</Button>
						{/snippet}
					</EmptyState>
				{:else}
					<EmptyState
						title="No notifications"
						description="You'll see alerts for migrations, backups, team activity, and more here."
					>
						{#snippet icon()}
							<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="1.5"
								stroke-linecap="round" stroke-linejoin="round">
								<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
								<path d="M13.73 21a2 2 0 0 1-3.46 0"/>
							</svg>
						{/snippet}
					</EmptyState>
				{/if}
			</div>

		{:else}
			<div class="notif-page-list">
				<NotificationList
					notifications={displayed}
					{loading}
					onread={handleRead}
					ondelete={handleDelete}
				/>

				<!-- Load more -->
				{#if hasMore && filter === 'all' && !loading}
					<div class="notif-load-more">
						<Button
							variant="secondary"
							size="sm"
							loading={loadingMore}
							onclick={loadMore}
						>
							{loadingMore ? 'Loading…' : 'Load more'}
						</Button>
					</div>
				{/if}
			</div>
		{/if}
	</main>
</div>

<style>
	.notif-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--bg);
	}

	/* ── Header ── */
	.notif-page-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 18px 32px;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
		flex-wrap: wrap;
	}

	.notif-page-header-left {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.notif-page-title {
		font-size: 1.125rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--text-primary);
	}

	.notif-page-header-right {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	/* Filter tabs */
	.notif-filter-tabs {
		display: flex;
		gap: 0;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 2px;
	}

	.notif-filter-tab {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 12px;
		background: none;
		border: none;
		border-radius: calc(var(--radius-md) - 2px);
		cursor: pointer;
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-muted);
		transition: background 80ms, color 80ms;
	}

	.notif-filter-tab:hover { color: var(--text-primary); }

	.notif-filter-tab.active {
		background: var(--surface);
		color: var(--text-primary);
		box-shadow: var(--shadow-xs);
	}

	.notif-tab-badge {
		font-size: 0.5625rem;
		font-family: var(--font-mono);
		font-weight: 700;
		background: var(--brand);
		color: white;
		border-radius: 999px;
		padding: 1px 5px;
		min-width: 16px;
		text-align: center;
		line-height: 1.5;
	}

	/* ── Content ── */
	.notif-page-content {
		flex: 1;
		overflow-y: auto;
	}

	.notif-page-list {
		max-width: 760px;
		margin: 0 auto;
		background: var(--surface);
		border-left: 1px solid var(--border);
		border-right: 1px solid var(--border);
		min-height: 100%;
	}

	.notif-page-empty {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		min-height: 400px;
	}

	/* Load more */
	.notif-load-more {
		display: flex;
		justify-content: center;
		padding: 20px;
		border-top: 1px solid var(--border);
	}

	@media (max-width: 640px) {
		.notif-page-header {
			padding: 14px 16px;
		}

		.notif-page-list {
			border-left: none;
			border-right: none;
		}
	}
</style>
