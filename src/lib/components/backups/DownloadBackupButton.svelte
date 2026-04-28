<!-- src/lib/components/backups/DownloadBackupButton.svelte -->
<script lang="ts">
	import { getBackupDownloadUrl } from '$lib/api/backups';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		connectionId: string;
		backupId: string;
		partCount?: number;
		label?: string;
	}

	let { connectionId, backupId, partCount = 1, label = 'Download' }: Props = $props();

	let downloading = $state(false);
	let showParts   = $state(false);

	async function downloadPart(part: number) {
		downloading = true;
		try {
			const res = await getBackupDownloadUrl(connectionId, backupId, part);
			// Open pre-signed URL in new tab
			window.open(res.url, '_blank');
			toasts.success(`Download started (part ${part} of ${res.total_parts})`);
		} catch (e: unknown) {
			toasts.error(e instanceof Error ? e.message : 'Download failed');
		} finally {
			downloading = false;
			showParts   = false;
		}
	}

	function handleClick() {
		if (partCount > 1) {
			showParts = !showParts;
		} else {
			downloadPart(1);
		}
	}
</script>

<div class="dbb-wrap">
	<button
		class="dbb-btn"
		onclick={handleClick}
		disabled={downloading}
		aria-haspopup={partCount > 1 ? 'listbox' : undefined}
	>
		{#if downloading}
			<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="13" height="13"
				viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M21 12a9 9 0 1 1-6.219-8.56"/>
			</svg>
		{:else}
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
				<polyline points="7 10 12 15 17 10"/>
				<line x1="12" y1="15" x2="12" y2="3"/>
			</svg>
		{/if}
		{label}
		{#if partCount > 1}
			<span class="dbb-parts-badge">{partCount} parts</span>
		{/if}
	</button>

	{#if showParts && partCount > 1}
		<div class="dbb-parts-menu" role="listbox">
			{#each Array(partCount) as _, i (i)}
				<button class="dbb-part-btn" onclick={() => downloadPart(i + 1)} role="option" aria-selected="false">
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/>
						<polyline points="13 2 13 9 20 9"/>
					</svg>
					Part {i + 1} of {partCount}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.dbb-wrap { position: relative; display: inline-flex; }

	.dbb-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 12px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		cursor: pointer;
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-secondary);
		transition: background 100ms, color 100ms, border-color 100ms;
	}
	.dbb-btn:hover:not(:disabled) { background: var(--surface-subtle); color: var(--text-primary); border-color: var(--border-strong); }
	.dbb-btn:disabled { opacity: 0.5; cursor: not-allowed; }

	.dbb-parts-badge {
		font-size: 0.5625rem;
		font-weight: 700;
		background: var(--brand-subtle);
		color: var(--brand);
		border-radius: var(--radius-xs);
		padding: 1px 5px;
	}

	.dbb-parts-menu {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		min-width: 140px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-lg);
		z-index: var(--z-dropdown);
		overflow: hidden;
		animation: scale-in 120ms var(--ease-out);
	}

	.dbb-part-btn {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 8px 12px;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 0.8125rem;
		color: var(--text-secondary);
		transition: background 60ms;
	}
	.dbb-part-btn:hover { background: var(--surface-subtle); color: var(--text-primary); }
</style>
