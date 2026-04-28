<!-- src/lib/components/monitoring/ActiveLocksTable.svelte -->
<script lang="ts">
	import type { LockInfo } from '$lib/api/monitoring';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		locks: LockInfo[];
		loading?: boolean;
		restricted?: boolean;
	}

	let { locks, loading = false, restricted = false }: Props = $props();

	function modeColor(mode: string): 'error' | 'warning' | 'neutral' {
		if (mode.includes('Exclusive') || mode.includes('Share')) return 'error';
		if (mode.includes('Row')) return 'warning';
		return 'neutral';
	}
</script>

<div class="locks-card">
	<div class="locks-header">
		<span class="locks-title">Active Locks</span>
		{#if !loading && !restricted}
			<span class="locks-count">
				{locks.length} lock{locks.length !== 1 ? 's' : ''}
				{#if locks.filter(l => !l.granted).length > 0}
					<span class="locks-waiting">·
						{locks.filter(l => !l.granted).length} waiting
					</span>
				{/if}
			</span>
		{/if}
	</div>

	{#if loading}
		<div class="locks-table-wrap">
			<table class="data-table">
				<thead>
					<tr>
						<th>PID</th>
						<th>Mode</th>
						<th>Table</th>
						<th>State</th>
						<th>Duration</th>
					</tr>
				</thead>
				<tbody>
					{#each Array(4) as _, i (i)}
						<tr>
							<td><Skeleton width="40px" height="11px" /></td>
							<td><Skeleton width="80px" height="11px" /></td>
							<td><Skeleton width="70px" height="11px" /></td>
							<td><Skeleton width="50px" height="16px" radius="999px" /></td>
							<td><Skeleton width="44px" height="11px" /></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

	{:else if restricted}
		<div class="locks-restricted">
			<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="1.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
				<path d="M7 11V7a5 5 0 0 1 10 0v4"/>
			</svg>
			Requires pg_locks access
		</div>

	{:else if locks.length === 0}
		<div class="locks-empty">
			<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="1.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="20 6 9 17 4 12"/>
			</svg>
			No active locks
		</div>

	{:else}
		<div class="locks-table-wrap">
			<table class="data-table">
				<thead>
					<tr>
						<th>PID</th>
						<th>Mode</th>
						<th>Table</th>
						<th>State</th>
						<th>Duration</th>
						<th>Query</th>
					</tr>
				</thead>
				<tbody>
					{#each locks as lock (lock.pid)}
						<tr class:waiting={!lock.granted} class:blocked={!lock.granted}>
							<td>
								<code class="lock-pid">{lock.pid}</code>
							</td>
							<td>
								<Badge variant={modeColor(lock.mode)}>{lock.mode}</Badge>
							</td>
							<td>
								{#if lock.table_name}
									<code class="lock-table">{lock.table_name}</code>
								{:else}
									<span class="lock-na">—</span>
								{/if}
							</td>
							<td>
								{#if lock.granted}
									<Badge variant="success">granted</Badge>
								{:else}
									<Badge variant="error">waiting</Badge>
								{/if}
							</td>
							<td>
								<span class="lock-duration">{lock.duration}</span>
							</td>
							<td>
								<span class="lock-query" title={lock.query}>
									{lock.query.replace(/\s+/g, ' ').slice(0, 60)}{lock.query.length > 60 ? '…' : ''}
								</span>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<style>
	.locks-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		box-shadow: var(--shadow-sm);
	}

	.locks-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 12px 16px;
		border-bottom: 1px solid var(--border);
	}

	.locks-title {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.locks-count {
		font-size: 0.6875rem;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.locks-waiting { color: var(--error); font-weight: 600; }

	.locks-table-wrap { overflow-x: auto; }

	:global(.data-table) tr.waiting td {
		background: color-mix(in srgb, var(--error) 4%, transparent);
	}

	.lock-pid {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-secondary);
		background: none;
		border: none;
		padding: 0;
	}

	.lock-table {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-primary);
		background: none;
		border: none;
		padding: 0;
	}

	.lock-na { color: var(--text-muted); font-size: 0.75rem; }

	.lock-duration {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-muted);
		white-space: nowrap;
	}

	.lock-query {
		font-family: var(--font-mono);
		font-size: 0.625rem;
		color: var(--text-muted);
		display: block;
		max-width: 240px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.locks-restricted, .locks-empty {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 20px 16px;
		font-size: 0.75rem;
		color: var(--text-muted);
		opacity: 0.7;
	}

	.locks-empty { color: var(--success); opacity: 1; }
</style>
