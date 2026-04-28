<!-- src/lib/components/extensions/ExtensionGrid.svelte -->
<script lang="ts">
	import type { Extension } from '$lib/api/extensions';
	import ExtensionCard from './ExtensionCard.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';

	interface Props {
		extensions: Extension[];
		loading?: boolean;
		oninstall?: (ext: Extension) => void;
		onuninstall?: (ext: Extension) => void;
		ondetails?: (ext: Extension) => void;
		installingId?: string | null;
		uninstallingId?: string | null;
	}

	let {
		extensions,
		loading = false,
		oninstall,
		onuninstall,
		ondetails,
		installingId = null,
		uninstallingId = null,
	}: Props = $props();
</script>

{#if loading}
	<div class="ext-grid">
		{#each Array(12) as _, i (i)}
			<div class="ext-skeleton">
				<div class="sk-header">
					<Skeleton width="32px" height="32px" radius="var(--radius-md)" />
					<div class="sk-col">
						<Skeleton width="60%" height="13px" />
						<Skeleton width="40%" height="10px" />
					</div>
					<Skeleton width="56px" height="18px" radius="999px" />
				</div>
				<Skeleton width="100%" height="11px" />
				<Skeleton width="80%" height="11px" />
				<div class="sk-footer">
					<Skeleton width="44px" height="16px" radius="999px" />
					<Skeleton width="60px" height="26px" radius="var(--radius-sm)" />
				</div>
			</div>
		{/each}
	</div>

{:else if extensions.length === 0}
	<EmptyState
		title="No extensions found"
		description="Try a different search or category filter."
	>
		{#snippet icon()}
			<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="1.5"
				stroke-linecap="round" stroke-linejoin="round">
				<path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/>
				<path d="M7 7h.01"/>
			</svg>
		{/snippet}
	</EmptyState>

{:else}
	<div class="ext-grid">
		{#each extensions as ext (ext.name)}
			<ExtensionCard
				extension={ext}
				{oninstall}
				{onuninstall}
				{ondetails}
				installing={installingId === ext.name}
				uninstalling={uninstallingId === ext.name}
			/>
		{/each}
	</div>
{/if}

<style>
	.ext-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 14px;
	}

	.ext-skeleton {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.sk-header {
		display: flex;
		align-items: flex-start;
		gap: 10px;
	}

	.sk-col {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.sk-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding-top: 6px;
		border-top: 1px solid var(--border);
	}
</style>
