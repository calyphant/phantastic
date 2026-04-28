<!-- src/lib/components/layout/MobileSidebarSheet.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		open: boolean;
		onclose: () => void;
		children: Snippet;
	}

	let { open, onclose, children }: Props = $props();
</script>

{#if open}
	<!-- Backdrop -->
	<div
		class="mobile-backdrop"
		onclick={onclose}
		aria-hidden="true"
	></div>

	<!-- Sheet -->
	<div
		class="mobile-sheet"
		role="dialog"
		aria-modal="true"
		aria-label="Navigation"
	>
		<div class="sheet-header">
			<button class="sheet-close" onclick={onclose} aria-label="Close navigation">
				<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
				</svg>
			</button>
		</div>
		<div class="sheet-body">
			{@render children()}
		</div>
	</div>
{/if}

<style>
	.mobile-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		z-index: calc(var(--z-overlay) + 1);
		backdrop-filter: blur(2px);
		animation: fade-in 200ms var(--ease-out);
	}

	.mobile-sheet {
		position: fixed;
		top: 0;
		left: 0;
		bottom: 0;
		width: min(280px, 85dvw);
		background: var(--surface);
		border-right: 1px solid var(--border);
		z-index: calc(var(--z-overlay) + 2);
		display: flex;
		flex-direction: column;
		animation: slide-in-left 250ms var(--ease-out);
		overflow: hidden;
	}

	.sheet-header {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		padding: 12px 12px 0;
		flex-shrink: 0;
	}

	.sheet-close {
		background: none;
		border: none;
		padding: 6px;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-md);
		display: flex;
		transition: color 120ms ease, background 120ms ease;
	}

	.sheet-close:hover {
		color: var(--text-primary);
		background: var(--surface-subtle);
	}

	.sheet-body {
		flex: 1;
		overflow-y: auto;
		padding: 8px 0;
	}
</style>
