<!-- src/lib/components/notifications/NotificationList.svelte -->
<script lang="ts">
	import type { Notification } from '$lib/api/notifications';
	import NotificationItem from './NotificationItem.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';

	interface Props {
		notifications: Notification[];
		loading?: boolean;
		onread?: (id: string) => void;
		ondelete?: (id: string) => void;
	}

	let { notifications, loading = false, onread, ondelete }: Props = $props();
</script>

<div class="notif-list" role="list" aria-label="Notifications">
	{#if loading}
		{#each Array(5) as _, i (i)}
			<div class="notif-sk" role="listitem">
				<Skeleton width="32px" height="32px" radius="var(--radius-md)" />
				<div class="notif-sk-col">
					<Skeleton width="60%" height="13px" />
					<Skeleton width="85%" height="11px" />
					<Skeleton width="35%" height="10px" />
				</div>
			</div>
		{/each}

	{:else if notifications.length === 0}
		<EmptyState
			title="All caught up"
			description="No notifications to show."
		>
			{#snippet icon()}
				<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="1.5"
					stroke-linecap="round" stroke-linejoin="round">
					<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
					<path d="M13.73 21a2 2 0 0 1-3.46 0"/>
					<polyline points="20 6 9 17 4 12"/>
				</svg>
			{/snippet}
		</EmptyState>

	{:else}
		{#each notifications as notif (notif.id)}
			<div role="listitem">
				<NotificationItem
					notification={notif}
					{onread}
					{ondelete}
				/>
			</div>
		{/each}
	{/if}
</div>

<style>
	.notif-list {
		display: flex;
		flex-direction: column;
	}

	.notif-sk {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 14px 16px;
		border-bottom: 1px solid var(--border);
	}

	.notif-sk-col {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
</style>
