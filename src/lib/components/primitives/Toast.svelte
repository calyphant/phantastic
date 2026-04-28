<script lang="ts">
	import { notificationsState } from '$lib/states/notifications.svelte';
</script>

<div class="fixed top-4 right-4 z-[var(--z-toast)] flex flex-col gap-2">
	{#each notificationsState.toasts as toast (toast.id)}
		<article class={`toast toast-${toast.level}`}>
			<div>
				<strong>{toast.title}</strong>
				{#if toast.body}<p class="m-0 mt-1 text-xs">{toast.body}</p>{/if}
			</div>
		</article>
	{/each}
</div>
