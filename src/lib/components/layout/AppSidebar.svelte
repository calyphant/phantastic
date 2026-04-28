<script lang="ts">
	import { page } from '$app/state';

	const items = [
		{ href: 'dashboard', label: 'Dashboard' },
		{ href: 'schema', label: 'Schema' },
		{ href: 'data', label: 'Data' },
		{ href: 'queries', label: 'Queries' },
		{ href: 'migrations', label: 'Migrations' },
		{ href: 'extensions', label: 'Extensions' },
		{ href: 'settings/profile', label: 'Settings' }
	];
</script>

<aside class="sidebar p-3">
	<h2 class="px-3 py-2 text-sm font-semibold">Calyphant</h2>
	<nav class="mt-2 flex flex-col gap-1">
		{#each items as item (item.href)}
			<a
				class={`nav-item ${page.url.pathname.includes(item.href) ? 'nav-item-active' : ''}`}
				href={item.href}
			>
				{item.label}
			</a>
		{/each}
	</nav>
</aside>
