<script lang="ts">
	import { cn } from '$lib/utils/cn';
	let {
		variant = 'primary',
		size = 'md',
		type = 'button',
		disabled = false,
		onclick,
		class: className = ''
	}: {
		variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
		size?: 'sm' | 'md' | 'lg';
		type?: 'button' | 'submit' | 'reset';
		disabled?: boolean;
		onclick?: (event: MouseEvent) => void;
		class?: string;
	} = $props();
</script>

<button
	{type}
	{disabled}
	onclick={onclick}
	class={cn(
		'btn',
		variant === 'primary' && 'btn-primary',
		variant === 'secondary' && 'btn-secondary',
		variant === 'ghost' && 'btn-ghost',
		variant === 'danger' && 'btn-danger',
		size === 'sm' && 'btn-sm',
		size === 'lg' && 'btn-lg',
		className
	)}
>
	<slot />
</button>
