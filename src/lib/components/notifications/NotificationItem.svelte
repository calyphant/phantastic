<!-- src/lib/components/notifications/NotificationItem.svelte -->
<script lang="ts">
	import type { Notification, NotificationKind } from '$lib/api/notifications';
	import { formatRelativeTime } from '$lib/utils/format';

	interface Props {
		notification: Notification;
		onread?: (id: string) => void;
		ondelete?: (id: string) => void;
	}

	let { notification: notif, onread, ondelete }: Props = $props();

	const kindConfig: Record<NotificationKind, { icon: string; color: string }> = {
		migration_applied:   { icon: '⇄', color: 'var(--success)' },
		migration_failed:    { icon: '⇄', color: 'var(--error)' },
		backup_completed:    { icon: '⊡', color: 'var(--success)' },
		backup_failed:       { icon: '⊡', color: 'var(--error)' },
		member_joined:       { icon: '⊕', color: 'var(--brand)' },
		member_left:         { icon: '⊖', color: 'var(--text-muted)' },
		invite_received:     { icon: '✉', color: 'var(--brand)' },
		connection_down:     { icon: '⊘', color: 'var(--error)' },
		connection_restored: { icon: '◎', color: 'var(--success)' },
		billing_upgraded:    { icon: '▲', color: 'var(--pulse)' },
		billing_cancelled:   { icon: '▼', color: 'var(--warning)' },
		storage_warning:     { icon: '⚡', color: 'var(--warning)' },
	};

	const cfg = $derived(kindConfig[notif.kind] ?? { icon: '●', color: 'var(--brand)' });
</script>

<div
	class="notif-item"
	class:unread={!notif.read}
	role="article"
	aria-label="{notif.title}{!notif.read ? ' (unread)' : ''}"
>
	<div class="notif-icon" style="color: {cfg.color};" aria-hidden="true">
		{cfg.icon}
	</div>

	<div class="notif-body">
		<div class="notif-title-row">
			<span class="notif-title">{notif.title}</span>
			{#if !notif.read}
				<span class="notif-unread-dot" aria-label="Unread"></span>
			{/if}
		</div>
		<p class="notif-body-text">{notif.body}</p>
		<div class="notif-meta">
			<span class="notif-time">{formatRelativeTime(notif.created_at)}</span>
			{#if notif.action_url}
				<a href={notif.action_url} class="notif-action-link">View →</a>
			{/if}
		</div>
	</div>

	<div class="notif-actions">
		{#if !notif.read && onread}
			<button
				class="notif-btn"
				onclick={() => onread?.(notif.id)}
				title="Mark as read"
				aria-label="Mark as read"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="20 6 9 17 4 12"/>
				</svg>
			</button>
		{/if}
		{#if ondelete}
			<button
				class="notif-btn notif-btn-del"
				onclick={() => ondelete?.(notif.id)}
				title="Delete"
				aria-label="Delete notification"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="18" y1="6" x2="6" y2="18"/>
					<line x1="6" y1="6" x2="18" y2="18"/>
				</svg>
			</button>
		{/if}
	</div>
</div>

<style>
	.notif-item {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 14px 16px;
		border-bottom: 1px solid var(--border);
		transition: background 80ms;
	}

	.notif-item:hover {
		background: var(--surface-subtle);
	}

	.notif-item.unread {
		background: color-mix(in srgb, var(--brand) 3%, var(--surface));
	}

	.notif-item.unread:hover {
		background: color-mix(in srgb, var(--brand) 5%, var(--surface));
	}

	.notif-icon {
		flex-shrink: 0;
		width: 32px;
		height: 32px;
		border-radius: var(--radius-md);
		background: var(--surface-subtle);
		display: flex;
		align-items: center;
		justify-content: center;
		font-family: var(--font-mono);
		font-size: 0.875rem;
		font-weight: 600;
		margin-top: 1px;
	}

	.notif-body {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.notif-title-row {
		display: flex;
		align-items: center;
		gap: 7px;
	}

	.notif-title {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
		line-height: 1.3;
	}

	.notif-unread-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--brand);
		flex-shrink: 0;
	}

	.notif-body-text {
		font-size: 0.75rem;
		color: var(--text-secondary);
		line-height: 1.5;
		margin: 0;
	}

	.notif-meta {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.notif-time {
		font-size: 0.625rem;
		color: var(--text-muted);
	}

	.notif-action-link {
		font-size: 0.625rem;
		font-weight: 500;
		color: var(--brand);
		text-decoration: none;
		transition: opacity 80ms;
	}
	.notif-action-link:hover { opacity: 0.7; }

	.notif-actions {
		display: flex;
		align-items: center;
		gap: 2px;
		flex-shrink: 0;
		opacity: 0;
		transition: opacity 120ms;
	}

	.notif-item:hover .notif-actions { opacity: 1; }

	.notif-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 26px;
		height: 26px;
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text-muted);
		transition: color 80ms, background 80ms;
	}
	.notif-btn:hover { color: var(--success); background: var(--success-subtle); }
	.notif-btn-del:hover { color: var(--error) !important; background: var(--error-subtle) !important; }
</style>
