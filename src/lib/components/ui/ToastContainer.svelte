<!-- src/lib/components/ui/ToastContainer.svelte -->
<script lang="ts">
	import { toasts } from '$lib/stores/toasts.svelte';
	import Toast from './Toast.svelte';
</script>

<!-- Fixed portal in bottom-right -->
<div class="toast-container" aria-label="Notifications" role="region">
	{#each toasts.items as toast (toast.id)}
		<Toast {toast} />
	{/each}
</div>

<style>
	.toast-container {
		position: fixed;
		bottom: 24px;
		right: 24px;
		z-index: var(--z-toast);
		display: flex;
		flex-direction: column;
		gap: 8px;
		pointer-events: none;
	}

	.toast-container :global(.toast) {
		pointer-events: all;
	}

	@media (max-width: 640px) {
		.toast-container {
			bottom: 16px;
			right: 12px;
			left: 12px;
		}

		.toast-container :global(.toast) {
			min-width: unset;
			max-width: unset;
			width: 100%;
		}
	}
</style>
