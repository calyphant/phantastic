<!-- src/routes/+layout.svelte -->
<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { theme } from '$lib/stores/theme.svelte';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();

	onMount(() => {
		// Sync theme store with what the anti-FOUC script already applied.
		// This also attaches the OS media query watcher if mode is "system".
		theme.init();
	});
</script>

<!-- No AppShell here — that lives only in (app)/+layout.svelte -->
{@render children()}
