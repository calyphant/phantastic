<!-- src/lib/components/ui/Breadcrumb.svelte -->
<script lang="ts">
	export interface BreadcrumbItem {
		label: string;
		href?: string;
	}

	interface Props {
		items: BreadcrumbItem[];
		class?: string;
	}

	let { items, class: className = '' }: Props = $props();
</script>

<nav class="breadcrumb {className}" aria-label="Breadcrumb">
	<ol class="breadcrumb-list">
		{#each items as item, i (item.label)}
			<li class="breadcrumb-item">
				{#if i < items.length - 1}
					{#if item.href}
						<a href={item.href} class="breadcrumb-link">{item.label}</a>
					{:else}
						<span class="breadcrumb-link">{item.label}</span>
					{/if}
					<span class="breadcrumb-sep" aria-hidden="true">
						<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="2.5"
							stroke-linecap="round" stroke-linejoin="round">
							<polyline points="9 18 15 12 9 6"/>
						</svg>
					</span>
				{:else}
					<span class="breadcrumb-current" aria-current="page">{item.label}</span>
				{/if}
			</li>
		{/each}
	</ol>
</nav>

<style>
	.breadcrumb-list {
		display: flex;
		align-items: center;
		gap: 2px;
		list-style: none;
		padding: 0;
		margin: 0;
		flex-wrap: wrap;
	}

	.breadcrumb-item {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	.breadcrumb-link {
		font-size: 0.8125rem;
		color: var(--text-muted);
		text-decoration: none;
		padding: 2px 4px;
		border-radius: var(--radius-sm);
		transition: color 120ms ease, background 120ms ease;
	}

	.breadcrumb-link:hover {
		color: var(--text-primary);
		background: var(--surface-subtle);
		text-decoration: none;
	}

	.breadcrumb-sep {
		color: var(--text-muted);
		opacity: 0.4;
		display: flex;
		align-items: center;
	}

	.breadcrumb-current {
		font-size: 0.8125rem;
		color: var(--text-primary);
		font-weight: 500;
		padding: 2px 4px;
	}
</style>
