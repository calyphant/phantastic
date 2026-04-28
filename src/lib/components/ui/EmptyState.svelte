<!-- src/lib/components/ui/EmptyState.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		description?: string;
		icon?: Snippet;
		action?: Snippet;
		class?: string;
	}

	let { title, description, icon, action, class: className = '' }: Props = $props();
</script>

<div class="empty-state {className}">
	{#if icon}
		<div class="empty-state-icon">
			{@render icon()}
		</div>
	{/if}
	<div class="empty-state-text">
		<p class="empty-title">{title}</p>
		{#if description}
			<p class="empty-desc">{description}</p>
		{/if}
	</div>
	{#if action}
		<div class="empty-action">
			{@render action()}
		</div>
	{/if}
</div>

<style>
	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 16px;
		padding: 64px 32px;
		text-align: center;
	}

	.empty-state-icon {
		opacity: 0.35;
		color: var(--text-muted);
	}

	.empty-state-text {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.empty-title {
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
	}

	.empty-desc {
		font-size: 0.8125rem;
		color: var(--text-muted);
		max-width: 320px;
		line-height: 1.6;
		margin: 0;
	}

	.empty-action {
		margin-top: 4px;
	}
</style>
