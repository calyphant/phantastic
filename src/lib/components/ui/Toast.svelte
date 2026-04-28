<!-- src/lib/components/ui/Toast.svelte -->
<script lang="ts">
	import type { Toast } from '$lib/stores/toasts.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';

	interface Props {
		toast: Toast;
	}

	let { toast }: Props = $props();

	const icons = {
		success: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/>`,
		error: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 18L18 6M6 6l12 12"/>`,
		warning: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>`,
		info: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>`,
	};

	const colors = {
		success: 'var(--success)',
		error: 'var(--error)',
		warning: 'var(--warning)',
		info: 'var(--brand)',
	};
</script>

<div
	class="toast toast-{toast.variant}"
	role="alert"
	aria-live="polite"
	onmouseenter={() => toasts.pause(toast.id)}
	onmouseleave={() => toasts.resume(toast.id)}
>
	<!-- Icon -->
	<span class="toast-icon" style="color: {colors[toast.variant]}">
		<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
			<!-- eslint-disable-next-line svelte/no-at-html-tags -->
			{@html icons[toast.variant]}
		</svg>
	</span>

	<!-- Content -->
	<div class="toast-content">
		<p class="toast-title">{toast.title}</p>
		{#if toast.description}
			<p class="toast-desc">{toast.description}</p>
		{/if}
		{#if toast.action}
			<button class="toast-action-btn" onclick={() => toast.action?.onClick()}>
				{toast.action.label}
			</button>
		{/if}
	</div>

	<!-- Dismiss -->
	<button
		class="toast-dismiss"
		onclick={() => toasts.dismiss(toast.id)}
		aria-label="Dismiss notification"
	>
		<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
		</svg>
	</button>

	<!-- Progress bar (only for timed toasts) -->
	{#if toast.duration > 0}
		<div
			class="toast-progress"
			style="
				background: {colors[toast.variant]};
				animation-duration: {toast.duration}ms;
			"
		></div>
	{/if}
</div>

<style>
	.toast {
		position: relative;
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 12px 14px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-lg);
		min-width: 300px;
		max-width: 420px;
		overflow: hidden;
		animation: toast-in 280ms var(--ease-out) both;
	}

	.toast-success { border-left: 3px solid var(--success); }
	.toast-error   { border-left: 3px solid var(--error); }
	.toast-warning { border-left: 3px solid var(--warning); }
	.toast-info    { border-left: 3px solid var(--brand); }

	.toast-icon {
		flex-shrink: 0;
		margin-top: 1px;
	}

	.toast-content {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.toast-title {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
		margin: 0;
		line-height: 1.4;
	}

	.toast-desc {
		font-size: 0.75rem;
		color: var(--text-secondary);
		margin: 0;
		line-height: 1.4;
	}

	.toast-action-btn {
		margin-top: 4px;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--brand);
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		text-align: left;
		transition: color 120ms ease;
	}

	.toast-action-btn:hover { color: var(--brand-hover); }

	.toast-dismiss {
		flex-shrink: 0;
		background: none;
		border: none;
		padding: 2px;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-xs);
		display: flex;
		align-items: center;
		transition: color 120ms ease, background 120ms ease;
		margin-top: 1px;
	}

	.toast-dismiss:hover {
		color: var(--text-secondary);
		background: var(--surface-subtle);
	}

	.toast-progress {
		position: absolute;
		bottom: 0;
		left: 0;
		height: 2px;
		width: 100%;
		transform-origin: left;
		opacity: 0.4;
		animation: toast-progress linear both;
	}

	@keyframes toast-in {
		from { opacity: 0; transform: translateX(16px) scale(0.97); }
		to   { opacity: 1; transform: translateX(0) scale(1); }
	}

	@keyframes toast-progress {
		from { transform: scaleX(1); }
		to   { transform: scaleX(0); }
	}
</style>
