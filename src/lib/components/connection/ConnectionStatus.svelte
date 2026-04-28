<!-- src/lib/components/connection/ConnectionStatus.svelte -->
<script lang="ts">
	import type { ConnectionStatus as Status } from '$lib/api/connections';

	interface Props {
		status: Status;
		size?: 'sm' | 'md';
	}

	let { status, size = 'md' }: Props = $props();

	const map = {
		active:   { label: 'Online',  class: 'status-pill-online' },
		inactive: { label: 'Offline', class: 'status-pill-offline' },
		error:    { label: 'Error',   class: 'status-pill-error' },
	};

	const info = $derived(map[status] ?? map.error);
</script>

<span class="status-pill {info.class}" class:sm={size === 'sm'}>
	<span class="dot dot-{status === 'active' ? 'success' : status === 'error' ? 'error' : 'muted'}"></span>
	{info.label}
</span>

<style>
	.sm {
		font-size: 0.625rem;
		padding: 1px 6px;
	}
</style>
