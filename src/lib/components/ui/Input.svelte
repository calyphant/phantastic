<!-- src/lib/components/ui/Input.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';

	interface Props extends Omit<HTMLInputAttributes, 'class' | 'value'> {
		value?:     string | number | readonly string[];
		label?:     string;
		error?:     string;
		hint?:      string;
		leading?:   Snippet;
		trailing?:  Snippet;
		class?:     string;
		wrapClass?: string;
	}

	let {
		value     = $bindable(''),
		label,
		error,
		hint,
		leading,
		trailing,
		class: className = '',
		wrapClass = '',
		id: propId,
		...attrs
	}: Props = $props();

	const fallbackId = `input-${Math.random().toString(36).slice(2, 7)}`;
	const inputId    = $derived(propId ?? fallbackId);
</script>

<div class="flex flex-col gap-1 {wrapClass}">
	{#if label}
		<label for={inputId} class="label">{label}</label>
	{/if}

	<div class="relative flex items-center">
		{#if leading}
			<span class="pointer-events-none absolute left-3 flex items-center text-(--text-muted)">
				{@render leading()}
			</span>
		{/if}

		<input
			id={inputId}
			bind:value
			class="input
				{leading ? 'pl-9' : ''}
				{trailing ? 'pr-9' : ''}
				{error ? 'input-error' : ''}
				{className}"
			{...attrs}
		/>

		{#if trailing}
			<span class="absolute right-3 flex items-center text-(--text-muted)">
				{@render trailing()}
			</span>
		{/if}
	</div>

	{#if error}
		<p class="field-error flex items-center gap-1">
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<circle cx="12" cy="12" r="10"/>
				<line x1="12" y1="8" x2="12" y2="12"/>
				<line x1="12" y1="16" x2="12.01" y2="16"/>
			</svg>
			{error}
		</p>
	{:else if hint}
		<p class="text-[11px] text-(--text-muted)">{hint}</p>
	{/if}
</div>
