<script lang="ts">
	import { presenceState } from '$lib/states/presence.svelte';
	import { workspaceState } from '$lib/states/workspace.svelte';
</script>

<header class="topbar justify-between">
	<div class="flex items-center gap-3">
		<div class="status-pill {presenceState.connected ? 'status-pill-online' : 'status-pill-offline'}">
			<span class="dot {presenceState.connected ? 'dot-success' : 'dot-muted'}"></span>
			{presenceState.connected ? 'Realtime Connected' : 'Offline'}
		</div>
		{#if presenceState.connecting}
			<span class="badge badge-warning">Reconnecting...</span>
		{/if}
	</div>

	<label class="flex items-center gap-2 text-xs text-text-secondary">
		Connection
		<select class="input w-64" bind:value={workspaceState.currentConnectionId}>
			{#each workspaceState.connections as c (c.id)}
				<option value={c.id}>{c.name} ({c.status})</option>
			{/each}
		</select>
	</label>
</header>
