<script lang="ts">
	import { workspaceState } from '$lib/states/workspace.svelte';
	let { data } = $props();
	$effect(() => {
		workspaceState.all = data.workspaces;
	});
</script>

<main class="mx-auto max-w-4xl p-6">
	<h1>Workspaces</h1>
	<div class="mt-4 grid gap-3 sm:grid-cols-2">
		{#each data.workspaces as w (w.id)}
			<a class="card p-4" href={`/${w.id}/dashboard`}>
				<h3 class="m-0">{w.name}</h3>
				<p class="mt-1 text-sm">{w.role} • {w.billing_tier}</p>
			</a>
		{/each}
	</div>
</main>
