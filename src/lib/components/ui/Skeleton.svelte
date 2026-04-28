<!-- src/lib/components/ui/Skeleton.svelte -->
<script lang="ts">
	interface Props {
		width?: string;
		height?: string;
		radius?: string;
		class?: string;
	}

	let {
		width = '100%',
		height = '16px',
		radius = 'var(--radius-sm)',
		class: className = '',
	}: Props = $props();
</script>

<span
	class="skeleton {className}"
	style="width:{width};height:{height};border-radius:{radius};"
	aria-hidden="true"
></span>

<style>
	.skeleton {
		display: block;
	}
</style>
