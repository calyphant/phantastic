<script lang="ts">
	let {
		open = false,
		title = 'Modal',
		onclose = () => {}
	}: {
		open?: boolean;
		title?: string;
		onclose?: () => void;
	} = $props();
</script>

{#if open}
	<div class="overlay-backdrop" role="button" tabindex="0" aria-label="Close modal" onclick={onclose}></div>
	<section class="modal" role="dialog" aria-modal="true" aria-label={title}>
		<header class="modal-header">
			<h3>{title}</h3>
			<button class="btn btn-ghost" onclick={onclose}>Close</button>
		</header>
		<div class="modal-body">
			<slot />
		</div>
	</section>
{/if}
