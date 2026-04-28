<!-- src/lib/components/connection/SleepingDbBanner.svelte -->
<script lang="ts">
	import { pingConnection } from '$lib/api/connections';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		onawake?: () => void;
	}

	let { connectionId, onawake }: Props = $props();

	let waking = $state(false);

	async function wake() {
		waking = true;
		try {
			await pingConnection(connectionId);
			toasts.success('Database is waking up', { description: 'It may take a moment to become fully available.' });
			onawake?.();
		} catch {
			toasts.error('Could not wake database', { description: 'Try refreshing the page.' });
		} finally {
			waking = false;
		}
	}
</script>

<div class="sleeping-banner" role="status">
	<span class="sleeping-icon" aria-hidden="true">
		<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/>
		</svg>
	</span>
	<span class="sleeping-text">
		<strong>Database is sleeping.</strong> Send a ping to wake it up.
	</span>
	<button
		class="btn btn-sm btn-secondary"
		onclick={wake}
		disabled={waking}
	>
		{#if waking}
			<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
			Waking…
		{:else}
			Wake up
		{/if}
	</button>
</div>

<style>
	.sleeping-banner {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 16px;
		background: var(--warning-subtle);
		border: 1px solid color-mix(in srgb, var(--warning) 30%, transparent);
		border-radius: var(--radius-md);
		font-size: 0.8125rem;
		color: var(--text-secondary);
	}

	.sleeping-icon {
		color: var(--warning);
		flex-shrink: 0;
		display: flex;
	}

	.sleeping-text {
		flex: 1;
		line-height: 1.4;
	}

	.sleeping-text strong {
		color: var(--text-primary);
		font-weight: 500;
	}
</style>
