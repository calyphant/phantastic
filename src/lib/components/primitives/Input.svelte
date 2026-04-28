<script lang="ts">
	import { cn } from '$lib/utils/cn';
	let {
		value = $bindable(''),
		name,
		id,
		placeholder = '',
		type = 'text',
		disabled = false,
		class: className = ''
	}: {
		value?: string;
		name?: string;
		id?: string;
		placeholder?: string;
		type?: string;
		disabled?: boolean;
		class?: string;
	} = $props();
</script>

<input bind:value {name} {id} {placeholder} {type} {disabled} class={cn('input', className)} />
