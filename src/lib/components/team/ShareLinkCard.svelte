<!-- src/lib/components/team/ShareLinkCard.svelte -->
<script lang="ts">
	import type { ShareLink } from '$lib/api/teams';
	import { formatRelativeTime, formatDate } from '$lib/utils/format';
	import { copyToClipboard } from '$lib/utils/clipboard';
	import { toasts } from '$lib/stores/toasts.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		link: ShareLink;
		onRevoke?: (token: string) => void;
		revoking?: boolean;
	}

	let { link, onRevoke, revoking = false }: Props = $props();

	let copied = $state(false);

	async function handleCopy() {
		const ok = await copyToClipboard(link.share_url);
		if (ok) {
			copied = true;
			setTimeout(() => (copied = false), 2000);
			toasts.success('Share link copied');
		} else {
			toasts.error('Failed to copy');
		}
	}

	const isExpired = $derived(
		link.expires_at ? new Date(link.expires_at) < new Date() : false
	);

	const isExhausted = $derived(
		link.max_uses !== null && link.use_count >= link.max_uses
	);
</script>

<div class="sl-card" class:expired={isExpired || isExhausted}>
	<div class="sl-card-header">
		<div class="sl-card-title-row">
			<span class="sl-label">{link.label}</span>
			<div class="sl-badges">
				<Badge variant="neutral">viewer</Badge>
				{#if isExpired}
					<Badge variant="error">Expired</Badge>
				{:else if isExhausted}
					<Badge variant="warning">Exhausted</Badge>
				{:else}
					<Badge variant="success">Active</Badge>
				{/if}
			</div>
		</div>

		<div class="sl-url-row">
			<code class="sl-url">{link.share_url}</code>
			<button
				class="sl-copy-btn"
				onclick={handleCopy}
				disabled={isExpired || isExhausted}
				aria-label="Copy share link"
				title={copied ? 'Copied!' : 'Copy link'}
			>
				{#if copied}
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<polyline points="20 6 9 17 4 12"/>
					</svg>
				{:else}
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
						<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
					</svg>
				{/if}
			</button>
		</div>
	</div>

	<div class="sl-card-footer">
		<div class="sl-footer-meta">
			<span class="sl-meta-item">
				<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
					<circle cx="9" cy="7" r="4"/>
				</svg>
				{link.use_count}{link.max_uses !== null ? `/${link.max_uses}` : ''} uses
			</span>

			{#if link.expires_at}
				<span class="sl-meta-item" class:sl-expired={isExpired}>
					<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<circle cx="12" cy="12" r="10"/>
						<polyline points="12 6 12 12 16 14"/>
					</svg>
					{isExpired ? 'Expired' : 'Expires'} {formatDate(link.expires_at)}
				</span>
			{:else}
				<span class="sl-meta-item">No expiry</span>
			{/if}

			<span class="sl-meta-item sl-created">
				Created {formatRelativeTime(link.created_at)}
			</span>
		</div>

		{#if onRevoke}
			<button
				class="sl-revoke-btn"
				onclick={() => onRevoke?.(link.token)}
				disabled={revoking}
				aria-label="Revoke {link.label}"
			>
				{#if revoking}
					<span class="sl-spinner" aria-hidden="true"></span>
					Revoking…
				{:else}
					Revoke
				{/if}
			</button>
		{/if}
	</div>
</div>

<style>
	.sl-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		transition: box-shadow 120ms;
	}

	.sl-card:hover { box-shadow: var(--shadow-sm); }

	.sl-card.expired {
		opacity: 0.65;
	}

	.sl-card-header {
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		border-bottom: 1px solid var(--border);
	}

	.sl-card-title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}

	.sl-label {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.sl-badges {
		display: flex;
		gap: 4px;
		align-items: center;
	}

	.sl-url-row {
		display: flex;
		align-items: center;
		gap: 8px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 6px 10px;
	}

	.sl-url {
		flex: 1;
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-secondary);
		background: none;
		border: none;
		padding: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sl-copy-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		background: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-xs);
		cursor: pointer;
		color: var(--text-muted);
		flex-shrink: 0;
		transition: color 80ms, background 80ms, border-color 80ms;
	}

	.sl-copy-btn:hover:not(:disabled) {
		color: var(--brand);
		background: var(--brand-subtle);
		border-color: color-mix(in srgb, var(--brand) 30%, transparent);
	}

	.sl-copy-btn:disabled { opacity: 0.4; cursor: not-allowed; }

	.sl-card-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 16px;
	}

	.sl-footer-meta {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}

	.sl-meta-item {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.sl-meta-item.sl-expired { color: var(--error); }
	.sl-created { color: var(--text-muted); font-style: italic; }

	.sl-revoke-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		background: none;
		border: 1px solid color-mix(in srgb, var(--error) 35%, transparent);
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 500;
		color: var(--error);
		flex-shrink: 0;
		transition: background 80ms;
	}

	.sl-revoke-btn:hover:not(:disabled) { background: var(--error-subtle); }
	.sl-revoke-btn:disabled { opacity: 0.5; cursor: not-allowed; }

	.sl-spinner {
		width: 10px;
		height: 10px;
		border: 1.5px solid currentColor;
		border-top-color: transparent;
		border-radius: 50%;
		animation: spin 0.6s linear infinite;
	}

	@keyframes spin { to { transform: rotate(360deg); } }
</style>
