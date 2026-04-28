<!-- src/lib/components/ui/Button.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Spinner from './Spinner.svelte';

	interface Props extends Omit<HTMLButtonAttributes, 'class'> {
		variant?:  'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost';
		size?:     'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';
		loading?:  boolean;
		class?:    string;
		children?: Snippet;
	}

	let {
		variant  = 'secondary',
		size     = 'md',
		loading  = false,
		class: className = '',
		children,
		disabled,
		...rest
	}: Props = $props();

	const variantClass: Record<string, string> = {
		primary:      'btn-primary',
		secondary:    'btn-secondary',
		ghost:        'btn-ghost',
		danger:       'btn-danger',
		'danger-ghost': 'btn-danger-ghost',
	};

	const sizeClass: Record<string, string> = {
		sm:      'btn-sm',
		md:      '',
		lg:      'btn-lg',
		icon:    'btn-icon',
		'icon-sm': 'btn-icon-sm',
	};

	const spinnerSize: Record<string, 'xs' | 'sm' | 'md'> = {
		sm: 'xs', md: 'sm', lg: 'sm', icon: 'sm', 'icon-sm': 'xs',
	};
</script>

<!--
	3D hover effect:
	- translateY(-2px) lifts the button
	- box-shadow deepens to simulate the lift
	- active press snaps it back down
	All driven by CSS custom properties on .btn-3d so it works for all variants.
-->
<button
	class="btn btn-3d {variantClass[variant]} {sizeClass[size]} {className}"
	disabled={disabled || loading}
	{...rest}
>
	{#if loading}
		<Spinner size={spinnerSize[size]} />
	{/if}
	{@render children?.()}
</button>

<style>
	.btn-3d {
		position: relative;
		transition:
			transform 100ms cubic-bezier(0.16, 1, 0.3, 1),
			box-shadow 100ms cubic-bezier(0.16, 1, 0.3, 1),
			background-color 120ms ease,
			border-color 120ms ease,
			color 120ms ease,
			opacity 120ms ease;
		/* bottom edge that creates the 3D illusion */
		box-shadow:
			0 1px 0 0 var(--btn-edge, rgba(0,0,0,0.18)),
			0 2px 4px rgba(0,0,0,0.06);
	}

	/* Primary gets a deeper blue edge */
	:global(.btn-3d.btn-primary) {
		--btn-edge: rgba(0, 0, 0, 0.30);
		box-shadow:
			0 1px 0 0 rgba(0, 0, 0, 0.30),
			0 2px 6px rgba(79, 124, 255, 0.25);
	}

	/* Secondary / ghost get a subtle edge */
	:global(.btn-3d.btn-secondary) {
		--btn-edge: var(--border-strong);
	}

	.btn-3d:not(:disabled):hover {
		transform: translateY(-2px);
		box-shadow:
			0 3px 0 0 var(--btn-edge, rgba(0,0,0,0.18)),
			0 6px 12px rgba(0,0,0,0.10);
	}

	:global(.btn-3d.btn-primary:not(:disabled):hover) {
		box-shadow:
			0 3px 0 0 rgba(0, 0, 0, 0.30),
			0 6px 16px rgba(79, 124, 255, 0.35);
	}

	.btn-3d:not(:disabled):active {
		transform: translateY(1px);
		box-shadow:
			0 0px 0 0 var(--btn-edge, rgba(0,0,0,0.18)),
			0 1px 2px rgba(0,0,0,0.06);
	}

	.btn-3d:disabled {
		box-shadow: none;
	}
</style>
