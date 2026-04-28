<!-- src/lib/components/query-editor/LoadQueryDialog.svelte -->
<script lang="ts">
	import Button from '../ui/Button.svelte';

	interface Props {
		open: boolean;
		onreplace: () => void;
		onappend: () => void;
		oncancel: () => void;
	}

	let {
		open,
		onreplace,
		onappend,
		oncancel,
	}: Props = $props();

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') oncancel();
	}
</script>

{#if open}
	<div class="lc-backdrop" onclick={oncancel} role="presentation" aria-hidden="true"></div>

	<div
		class="lc-dialog"
		role="alertdialog"
		aria-modal="true"
		aria-labelledby="lc-title"
		onkeydown={handleKeydown}
		tabindex="-1"
	>
		<div class="lc-header">
			<span class="lc-icon" aria-hidden="true">
				<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round">
					<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
					<polyline points="14 2 14 8 20 8"/>
					<line x1="16" y1="13" x2="8" y2="13"/>
					<line x1="16" y1="17" x2="8" y2="17"/>
					<polyline points="10 9 9 9 8 9"/>
				</svg>
			</span>
			<h2 id="lc-title" class="lc-title">Load query</h2>
		</div>

		<p class="lc-desc">You already have a query in the editor. Would you like to add the new query to the next line or replace it entirely?</p>

		<div class="lc-footer">
			<Button variant="ghost" onclick={oncancel}>
				Cancel
			</Button>
			<Button variant="secondary" onclick={onappend}>
				Add to next line
			</Button>
			<Button variant="primary" onclick={onreplace}>
				Replace
			</Button>
		</div>
	</div>
{/if}

<style>
	.lc-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		z-index: calc(var(--z-modal) - 1);
		backdrop-filter: blur(2px);
		animation: fade-in 150ms var(--ease-out);
	}

	.lc-dialog {
		position: fixed;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		z-index: var(--z-modal);
		width: min(420px, calc(100dvw - 32px));
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-xl);
		box-shadow: var(--shadow-xl);
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 16px;
		animation: scale-in 160ms var(--ease-out);
		outline: none;
	}

	.lc-header {
		display: flex;
		align-items: flex-start;
		gap: 12px;
	}

	.lc-icon {
		flex-shrink: 0;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--brand-subtle);
		color: var(--brand);
	}

	.lc-title {
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
		padding-top: 6px;
		line-height: 1.3;
	}

	.lc-desc {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		margin: 0;
		line-height: 1.6;
		padding-left: 48px;
	}

	.lc-footer {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 4px;
	}
</style>
