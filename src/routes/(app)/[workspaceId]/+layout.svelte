<script lang="ts">
	import AppSidebar from '$lib/components/layout/AppSidebar.svelte';
	import Topbar from '$lib/components/layout/Topbar.svelte';
	import { workspaceState } from '$lib/states/workspace.svelte';
	let { data, children } = $props();
	$effect(() => {
		workspaceState.current = data.currentWorkspace;
		workspaceState.connections = data.connections;
		if (!workspaceState.currentConnectionId && data.connections.length) {
			workspaceState.currentConnectionId = data.connections[0].id;
		}
	});
</script>

<div class="app-shell">
	<AppSidebar />
	<Topbar />
	<main class="main-content p-6">{@render children()}</main>
</div>
