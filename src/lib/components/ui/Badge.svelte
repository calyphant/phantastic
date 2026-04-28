<!-- src/lib/components/ui/Badge.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	type Variant = 'neutral' | 'brand' | 'success' | 'error' | 'warning' | 'info' | 'pulse' | 'table' | 'column' | 'index' | 'relation';

	interface Props {
		variant?: Variant;
		class?: string;
		children?: Snippet;
	}

	let { variant = 'neutral', class: className = '', children }: Props = $props();
</script>

<span class="badge badge-{variant} {className}">
	{@render children?.()}
</span>
