<script lang="ts">
	import { workspaceState } from '$lib/states/workspace.svelte';
</script>

<section class="grid gap-4 md:grid-cols-3">
	<article class="card p-4 md:col-span-2">
		<h2 class="m-0">{workspaceState.current?.name}</h2>
		<p class="mt-2 text-sm">
			You now have a working app shell: select a connection at the top, run SQL in Query Studio,
			browse live table rows, and manage connections in settings.
		</p>
		<div class="mt-3 flex gap-2">
			<a class="btn btn-secondary" href="../queries">Open Query Studio</a>
			<a class="btn btn-secondary" href="../data">Browse Data</a>
		</div>
	</article>
	<article class="card p-4">
		<h3 class="m-0">Workspace Snapshot</h3>
		<ul class="mt-3 space-y-2 text-sm text-text-secondary">
			<li>Connections: {workspaceState.connections.length}</li>
			<li>Current role: {workspaceState.current?.role}</li>
			<li>Billing tier: {workspaceState.current?.billing_tier}</li>
		</ul>
	</article>
</section>
