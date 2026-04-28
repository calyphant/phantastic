<script lang="ts">
	import { page } from '$app/state';
	let { children } = $props();
	const items = ['profile', 'team', 'billing', 'ai', 'backups', 'connections'];
</script>

<div class="grid gap-4 md:grid-cols-[220px_1fr]">
	<aside class="card p-3">
		{#each items as item (item)}
			<a class={`nav-item ${page.url.pathname.endsWith(item) ? 'nav-item-active' : ''}`} href={item}
				>{item}</a
			>
		{/each}
	</aside>
	<div>{@render children()}</div>
</div>
