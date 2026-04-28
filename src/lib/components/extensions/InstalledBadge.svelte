<!-- src/lib/components/extensions/InstalledBadge.svelte -->
<script lang="ts">
	interface Props {
		version?: string | null;
		size?: 'sm' | 'md';
	}

	let { version = null, size = 'md' }: Props = $props();
</script>

<span class="installed-badge installed-badge-{size}" title={version ? `v${version} installed` : 'Installed'}>
	<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24"
		fill="none" stroke="currentColor" stroke-width="3"
		stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
		<polyline points="20 6 9 17 4 12"/>
	</svg>
	{#if version}
		<span>v{version}</span>
	{:else}
		<span>Installed</span>
	{/if}
</span>

<style>
	.installed-badge {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-weight: 600;
		border-radius: 999px;
		background: var(--success-subtle);
		color: var(--success);
		border: 1px solid color-mix(in srgb, var(--success) 25%, transparent);
	}

	.installed-badge-md {
		font-size: 0.6875rem;
		padding: 2px 8px;
	}

	.installed-badge-sm {
		font-size: 0.5625rem;
		padding: 1px 6px;
	}
</style>
