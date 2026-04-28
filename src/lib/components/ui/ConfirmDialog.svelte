<!-- src/lib/components/ui/ConfirmDialog.svelte -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';

	interface Props {
		open: boolean;
		title: string;
		description?: string;
		confirmLabel?: string;
		cancelLabel?: string;
		variant?: 'danger' | 'primary';
		loading?: boolean;
		onconfirm: () => void;
		oncancel: () => void;
		children?: Snippet;
	}

	let {
		open,
		title,
		description,
		confirmLabel = 'Confirm',
		cancelLabel = 'Cancel',
		variant = 'danger',
		loading = false,
		onconfirm,
		oncancel,
		children,
	}: Props = $props();

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') oncancel();
		if (e.key === 'Enter' && !loading) onconfirm();
	}
</script>

{#if open}
	<div class="cd-backdrop" onclick={oncancel} role="presentation" aria-hidden="true"></div>

	<div
		class="cd-dialog"
		role="alertdialog"
		aria-modal="true"
		aria-labelledby="cd-title"
		aria-describedby={description ? 'cd-desc' : undefined}
		onkeydown={handleKeydown}
		tabindex="-1"
	>
		<div class="cd-header">
			<span class="cd-icon {variant}" aria-hidden="true">
				{#if variant === 'danger'}
					<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round">
						<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
						<line x1="12" y1="9" x2="12" y2="13"/>
						<line x1="12" y1="17" x2="12.01" y2="17"/>
					</svg>
				{:else}
					<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round">
						<circle cx="12" cy="12" r="10"/>
						<line x1="12" y1="8" x2="12" y2="12"/>
						<line x1="12" y1="16" x2="12.01" y2="16"/>
					</svg>
				{/if}
			</span>
			<h2 id="cd-title" class="cd-title">{title}</h2>
		</div>

		{#if description}
			<p id="cd-desc" class="cd-desc">{description}</p>
		{/if}

		{#if children}
			<div class="cd-body">{@render children()}</div>
		{/if}

		<div class="cd-footer">
			<Button variant="ghost" onclick={oncancel} disabled={loading}>
				{cancelLabel}
			</Button>
			<Button variant={variant === 'danger' ? 'danger' : 'primary'} onclick={onconfirm} {loading}>
				{loading ? 'Working…' : confirmLabel}
			</Button>
		</div>
	</div>
{/if}

<style>
	.cd-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		z-index: calc(var(--z-modal) - 1);
		backdrop-filter: blur(2px);
		animation: fade-in 150ms var(--ease-out);
	}

	.cd-dialog {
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

	.cd-header {
		display: flex;
		align-items: flex-start;
		gap: 12px;
	}

	.cd-icon {
		flex-shrink: 0;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.cd-icon.danger {
		background: var(--error-subtle);
		color: var(--error);
	}

	.cd-icon.primary {
		background: var(--brand-subtle);
		color: var(--brand);
	}

	.cd-title {
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
		padding-top: 6px;
		line-height: 1.3;
	}

	.cd-desc {
		font-size: 0.8125rem;
		color: var(--text-secondary);
		margin: 0;
		line-height: 1.6;
		padding-left: 48px;
	}

	.cd-body {
		padding-left: 48px;
	}

	.cd-footer {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 4px;
	}
</style>
