<!-- src/lib/components/table-editor/LockIndicator.svelte -->
<script lang="ts">
	import type { ActiveLock } from '$lib/api/tables';
	import { formatRelativeTime } from '$lib/utils/format';

	interface Props {
		lock: ActiveLock;
		isMe?: boolean;
	}

	let { lock, isMe = false }: Props = $props();

	function getInitials(email: string): string {
		return email.split('@')[0].slice(0, 2).toUpperCase();
	}
</script>

<div class="lock-indicator" class:mine={isMe} title="{isMe ? 'You are' : lock.user_email + ' is'} editing this row">
	<span class="lock-avatar" aria-hidden="true">
		{getInitials(lock.user_email)}
	</span>
	{#if !isMe}
		<span class="lock-tooltip">
			<strong>{lock.user_email}</strong>
			<span>editing since {formatRelativeTime(lock.claimed_at)}</span>
		</span>
	{/if}
</div>

<style>
	.lock-indicator {
		position: relative;
		display: inline-flex;
		align-items: center;
	}

	.lock-avatar {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: var(--warning);
		color: white;
		font-size: 0.5rem;
		font-weight: 700;
		display: flex;
		align-items: center;
		justify-content: center;
		border: 1.5px solid var(--surface);
		flex-shrink: 0;
		cursor: default;
	}

	.mine .lock-avatar {
		background: var(--brand);
	}

	.lock-tooltip {
		display: none;
		position: absolute;
		bottom: calc(100% + 6px);
		left: 50%;
		transform: translateX(-50%);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-lg);
		padding: 6px 10px;
		white-space: nowrap;
		z-index: var(--z-tooltip);
		flex-direction: column;
		gap: 2px;
		pointer-events: none;
	}

	.lock-tooltip strong {
		font-size: 0.6875rem;
		color: var(--text-primary);
		font-weight: 600;
		display: block;
	}

	.lock-tooltip span {
		font-size: 0.625rem;
		color: var(--text-muted);
		display: block;
	}

	.lock-indicator:hover .lock-tooltip {
		display: flex;
	}
</style>
