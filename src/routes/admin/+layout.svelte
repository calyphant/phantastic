<script lang="ts">
	import AdminSidebar from '$lib/components/layout/AdminSidebar.svelte';
	let { children } = $props();
</script>

<div class="app-shell">
	<AdminSidebar />
	<header class="topbar"><strong>Platform Administration</strong></header>
	<main class="main-content p-6">{@render children()}</main>
</div>
