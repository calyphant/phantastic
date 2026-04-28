<!-- src/lib/components/connection/ConnectionCard.svelte -->
<script lang="ts">
	import type { Connection } from '$lib/api/connections';
	import { pingConnection } from '$lib/api/connections';
	import { toasts } from '$lib/stores/toasts.svelte';
	import ConnectionStatus from './ConnectionStatus.svelte';
	import { formatRelativeTime } from '$lib/utils/format';

	interface Props {
		connection: Connection;
		onDelete?: (conn: Connection) => void;
	}

	let { connection, onDelete }: Props = $props();

	let pinging = $state(false);

	const cloudIcons: Record<string, string> = {
		neon:      '🟢',
		supabase:  '⚡',
		railway:   '🚂',
		render:    '🔷',
		aws_rds:   '☁️',
		google_cloud_sql: '🔵',
		azure:     '☁️',
		local:     '💻',
		unknown:   '🔌',
	};

	async function ping() {
		pinging = true;
		try {
			const res = await pingConnection(connection.id);
			if (res.success) {
				toasts.success('Ping successful', { description: 'Database is responding.' });
			} else {
				toasts.warning('Ping failed', { description: res.message });
			}
		} catch {
			toasts.error('Could not ping database');
		} finally {
			pinging = false;
		}
	}
</script>

<article class="conn-card card">
	<!-- Clickable main area navigates to overview -->
	<a href="/connections/{connection.id}/overview" class="conn-card-body" aria-label="Open {connection.name}">
		<!-- Header -->
		<div class="conn-card-header">
			<span class="conn-provider-icon" aria-hidden="true">
				{cloudIcons[connection.cloud_provider] ?? '🔌'}
			</span>
			<div class="conn-info">
				<span class="conn-name">{connection.name}</span>
				<span class="conn-host">{connection.host}:{connection.port}/{connection.database}</span>
			</div>
			<ConnectionStatus status={connection.status} size="sm" />
		</div>

		<!-- Meta row -->
		<div class="conn-meta">
			<span class="conn-meta-item">
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
				{connection.last_connected_at ? formatRelativeTime(connection.last_connected_at) : 'Never'}
			</span>
			<span class="conn-meta-item">
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/></svg>
				PG {connection.pg_version?.split(' ')[0] ?? '—'}
			</span>
		</div>
	</a>

	<!-- Quick actions — outside the <a> so no nesting -->
	<div class="conn-actions" role="group" aria-label="Connection actions">
		<!-- Ping -->
		<button
			class="conn-action-btn"
			onclick={ping}
			disabled={pinging}
			aria-label="Ping connection"
			title="Ping"
		>
			{#if pinging}
				<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
			{:else}
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>
				</svg>
			{/if}
		</button>

		<!-- Tables shortcut -->
		<a
			href="/connections/{connection.id}/tables"
			class="conn-action-btn"
			aria-label="Open tables"
			title="Tables"
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M3 3h18v18H3z"/><path d="M3 9h18M3 15h18M9 3v18"/>
			</svg>
		</a>

		<!-- Query shortcut -->
		<a
			href="/connections/{connection.id}/query"
			class="conn-action-btn"
			aria-label="Open query editor"
			title="Query"
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>
			</svg>
		</a>

		<!-- Delete -->
		{#if onDelete}
			<button
				class="conn-action-btn conn-delete-btn"
				onclick={() => onDelete?.(connection)}
				aria-label="Delete connection"
				title="Delete"
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>
				</svg>
			</button>
		{/if}
	</div>
</article>

<style>
	.conn-card {
		display: flex;
		flex-direction: column;
		padding: 0;
		overflow: hidden;
		transition:
			box-shadow 150ms var(--ease-out),
			border-color 150ms var(--ease-out),
			transform 150ms var(--ease-out);
	}

	.conn-card:hover {
		border-color: var(--border-strong);
		box-shadow: var(--shadow-md);
		transform: translateY(-1px);
	}

	/* The clickable body area */
	.conn-card-body {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
		text-decoration: none;
		color: inherit;
		flex: 1;
	}

	.conn-card-body:hover {
		text-decoration: none;
		background: color-mix(in srgb, var(--brand) 2%, transparent);
	}

	.conn-card-header {
		display: flex;
		align-items: flex-start;
		gap: 10px;
	}

	.conn-provider-icon {
		font-size: 1.25rem;
		line-height: 1;
		flex-shrink: 0;
		margin-top: 1px;
	}

	.conn-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.conn-name {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.conn-host {
		font-size: 0.6875rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.conn-meta {
		display: flex;
		gap: 14px;
	}

	.conn-meta-item {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.conn-actions {
		display: flex;
		gap: 4px;
		border-top: 1px solid var(--border);
		padding: 10px 16px;
	}

	.conn-action-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border-radius: var(--radius-md);
		background: none;
		border: 1px solid var(--border);
		cursor: pointer;
		color: var(--text-muted);
		text-decoration: none;
		transition: color 120ms ease, background 120ms ease, border-color 120ms ease;
	}

	.conn-action-btn:hover {
		color: var(--text-primary);
		background: var(--surface-subtle);
		border-color: var(--border-strong);
		text-decoration: none;
	}

	.conn-action-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
