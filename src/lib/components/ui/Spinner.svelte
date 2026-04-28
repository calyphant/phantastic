<!-- src/lib/components/ui/Spinner.svelte -->
<script lang="ts">
	interface Props {
		size?: 'xs' | 'sm' | 'md' | 'lg';
		class?: string;
	}

	let { size = 'md', class: className = '' }: Props = $props();

	const sizes = {
		xs: 'w-3 h-3',
		sm: 'w-4 h-4',
		md: 'w-5 h-5',
		lg: 'w-7 h-7',
	};
</script>

<svg
	class="animate-spin text-current {sizes[size]} {className}"
	xmlns="http://www.w3.org/2000/svg"
	fill="none"
	viewBox="0 0 24 24"
	aria-hidden="true"
>
	<circle
		class="opacity-20"
		cx="12"
		cy="12"
		r="10"
		stroke="currentColor"
		stroke-width="3"
	/>
	<path
		class="opacity-80"
		fill="currentColor"
		d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
	/>
</svg>
