<!-- src/lib/components/schema/SqlPreviewPanel.svelte -->
<script lang="ts">
	import type { SqlPreviewResponse } from '$lib/api/schema';
	import CodeBlock from '$lib/components/ui/CodeBlock.svelte';
	import Button from '$lib/components/ui/Button.svelte';

	interface Props {
		preview: SqlPreviewResponse;
		title?: string;
		applying?: boolean;
		onApply: (confirmToken?: string | null) => void;
		onCancel: () => void;
	}

	let {
		preview,
		title = 'SQL Preview',
		applying = false,
		onApply,
		onCancel,
	}: Props = $props();

	const hasDestructive = $derived(preview.sql.some(s =>
		/\b(DROP|TRUNCATE|DELETE)\b/i.test(s)
	));

	const combinedSql = $derived(preview.sql.join('\n\n'));
</script>

<div class="sql-preview-panel">
	<div class="spp-header">
		<div class="spp-header-left">
			<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>
			</svg>
			<span class="spp-title">{title}</span>
		</div>

		{#if preview.dry_run}
			<span class="spp-dry-run-badge">dry run</span>
		{/if}
	</div>

	<!-- Warning banner for destructive SQL -->
	{#if hasDestructive}
		<div class="spp-destructive-warn">
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
				<line x1="12" y1="9" x2="12" y2="13"/>
				<line x1="12" y1="17" x2="12.01" y2="17"/>
			</svg>
			This operation is destructive and cannot be undone.
		</div>
	{/if}

	<!-- Extensions required -->
	{#if preview.extensions_required?.length}
		<div class="spp-ext-warn">
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/>
				<path d="M7 7h.01"/>
			</svg>
			Requires extension{preview.extensions_required.length > 1 ? 's' : ''}:
			{#each preview.extensions_required as ext (ext)}
				<code class="spp-ext-name">{ext}</code>
			{/each}
		</div>
	{/if}

	<!-- Error -->
	{#if preview.error}
		<div class="spp-error">
			<code>{preview.error}</code>
		</div>
	{/if}

	<!-- SQL -->
	<div class="spp-sql">
		<CodeBlock
			code={combinedSql}
			language="sql"
			showLineNumbers
			maxHeight="240px"
		/>
	</div>

	<!-- Message from server -->
	{#if preview.message}
		<p class="spp-message">{preview.message}</p>
	{/if}

	<!-- Actions -->
	<div class="spp-footer">
		<Button variant="ghost" onclick={onCancel} disabled={applying}>Cancel</Button>
		<Button
			variant={hasDestructive ? 'danger' : 'primary'}
			loading={applying}
			disabled={!!preview.error || applying}
			onclick={() => onApply(preview.confirm_token)}
		>
			{#if applying}
				Applying…
			{:else if preview.requires_confirmation}
				Confirm & apply
			{:else}
				Apply
			{/if}
		</Button>
	</div>
</div>

<style>
	.sql-preview-panel {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		display: flex;
		flex-direction: column;
		gap: 0;
	}

	.spp-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 14px;
		background: var(--surface-subtle);
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.spp-header-left {
		display: flex;
		align-items: center;
		gap: 7px;
		color: var(--text-secondary);
	}

	.spp-title {
		font-size: 0.8125rem;
		font-weight: 600;
	}

	.spp-dry-run-badge {
		font-size: 0.5625rem;
		font-weight: 700;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		background: var(--brand-subtle);
		color: var(--brand);
		border: 1px solid color-mix(in srgb, var(--brand) 30%, transparent);
		border-radius: var(--radius-xs);
		padding: 2px 6px;
	}

	.spp-destructive-warn {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 8px 14px;
		background: var(--error-subtle);
		border-bottom: 1px solid color-mix(in srgb, var(--error) 20%, transparent);
		font-size: 0.75rem;
		color: var(--error);
		font-weight: 500;
	}

	.spp-ext-warn {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 7px 14px;
		background: var(--warning-subtle);
		border-bottom: 1px solid color-mix(in srgb, var(--warning) 20%, transparent);
		font-size: 0.75rem;
		color: var(--warning);
	}

	.spp-ext-name {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		background: none;
		border: none;
		padding: 0;
		font-weight: 600;
	}

	.spp-error {
		padding: 8px 14px;
		background: var(--error-subtle);
		border-bottom: 1px solid color-mix(in srgb, var(--error) 20%, transparent);
	}

	.spp-error code {
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--error);
		background: none;
		border: none;
		padding: 0;
	}

	.spp-sql { flex: 1; }

	.spp-sql :global(.code-block) {
		border-radius: 0;
		border-left: none;
		border-right: none;
		border-top: none;
	}

	.spp-message {
		padding: 8px 14px;
		font-size: 0.75rem;
		color: var(--text-muted);
		margin: 0;
		border-top: 1px solid var(--border);
		background: var(--surface-subtle);
	}

	.spp-footer {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding: 12px 14px;
		border-top: 1px solid var(--border);
		flex-shrink: 0;
	}
</style>
