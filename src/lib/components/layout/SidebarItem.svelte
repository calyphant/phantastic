<!-- src/lib/components/layout/SidebarItem.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		href: string;
		label: string;
		active?: boolean;
		collapsed?: boolean;
		icon: Snippet;
		badge?: Snippet;
	}

	let { href, label, active = false, collapsed = false, icon, badge }: Props = $props();
</script>

<a
	{href}
	class="sidebar-item"
	class:active
	class:collapsed
	aria-label={collapsed ? label : undefined}
	title={collapsed ? label : undefined}
	aria-current={active ? 'page' : undefined}
>
	<span class="sidebar-item-icon">
		{@render icon()}
	</span>
	{#if !collapsed}
		<span class="sidebar-item-label">{label}</span>
		{#if badge}
			<span class="sidebar-item-badge">
				{@render badge()}
			</span>
		{/if}
	{/if}
</a>

<style>
	.sidebar-item {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 10px;
		border-radius: var(--radius-md);
		font-size: 0.8125rem;
		font-weight: 400;
		color: var(--text-secondary);
		text-decoration: none;
		transition:
			background-color var(--duration-fast) var(--ease-out),
			color var(--duration-fast) var(--ease-out);
		white-space: nowrap;
	}

	.sidebar-item:hover {
		background: var(--surface-subtle);
		color: var(--text-primary);
		text-decoration: none;
	}

	.sidebar-item.active {
		background: var(--brand-subtle);
		color: var(--brand);
		font-weight: 500;
	}

	.sidebar-item.active:hover {
		background: var(--brand-subtle);
		color: var(--brand);
	}

	.sidebar-item.collapsed {
		padding: 8px;
		justify-content: center;
		width: 36px;
	}

	.sidebar-item-icon {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 16px;
		height: 16px;
	}

	.sidebar-item-label {
		flex: 1;
	}

	.sidebar-item-badge {
		flex-shrink: 0;
		margin-left: auto;
	}
</style>
