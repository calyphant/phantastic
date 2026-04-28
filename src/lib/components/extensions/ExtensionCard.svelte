<!-- src/lib/components/extensions/ExtensionCard.svelte -->
<script lang="ts">
	import type { Extension } from '$lib/api/extensions';
	import Badge from '$lib/components/ui/Badge.svelte';

	interface Props {
		extension: Extension;
		oninstall?: (ext: Extension) => void;
		onuninstall?: (ext: Extension) => void;
		ondetails?: (ext: Extension) => void;
		installing?: boolean;
		uninstalling?: boolean;
	}

	let {
		extension: ext,
		oninstall,
		onuninstall,
		ondetails,
		installing = false,
		uninstalling = false,
	}: Props = $props();

	const categoryColors: Record<string, string> = {
		ai: 'pulse',
		data_types: 'brand',
		geospatial: 'success',
		language: 'info',
		monitoring: 'warning',
		performance: 'brand',
		search: 'info',
		security: 'error',
		time_series: 'warning',
		utility: 'neutral',
		other: 'neutral',
	};

	const categoryIcons: Record<string, string> = {
		ai: '✦',
		data_types: '◈',
		geospatial: '◎',
		language: '⌘',
		monitoring: '⚡',
		performance: '▲',
		search: '⊕',
		security: '⊗',
		time_series: '◷',
		utility: '⬡',
		other: '◇',
	};

	const variant = $derived((categoryColors[ext.category] ?? 'neutral') as 'brand' | 'success' | 'info' | 'warning' | 'error' | 'neutral' | 'pulse');
	const icon    = $derived(categoryIcons[ext.category] ?? '◇');
	const busy    = $derived(installing || uninstalling);
</script>

<div class="ext-card" class:installed={ext.installed} role="article" aria-label={ext.display_name}>
	<!-- Header -->
	<div class="ext-card-header">
		<span class="ext-cat-icon" aria-hidden="true">{icon}</span>
		<div class="ext-card-meta">
			<div class="ext-card-title-row">
				<span class="ext-name">{ext.display_name}</span>
				{#if ext.installed}
					<span class="ext-installed-dot" title="Installed" aria-label="Installed"></span>
				{/if}
				{#if ext.is_curated}
					<span class="ext-curated" title="Curated extension" aria-label="Curated">★</span>
				{/if}
			</div>
			<code class="ext-pkg-name">{ext.name}</code>
		</div>
		<Badge {variant}>{ext.category.replace('_', ' ')}</Badge>
	</div>

	<!-- Description -->
	<p class="ext-desc">{ext.description}</p>

	<!-- Chips -->
	{#if ext.adds_types.length > 0 || ext.adds_functions.length > 0 || ext.adds_index_methods.length > 0}
		<div class="ext-chips">
			{#each ext.adds_types.slice(0, 3) as t (t)}
				<span class="ext-chip chip-type">{t}</span>
			{/each}
			{#each ext.adds_functions.slice(0, 2) as f (f)}
				<span class="ext-chip chip-fn">{f}()</span>
			{/each}
			{#each ext.adds_index_methods.slice(0, 2) as m (m)}
				<span class="ext-chip chip-idx">{m} index</span>
			{/each}
		</div>
	{/if}

	<!-- Footer -->
	<div class="ext-card-footer">
		<div class="ext-footer-left">
			{#if ext.installed}
				<span class="ext-version installed">v{ext.installed_version}</span>
			{:else}
				<span class="ext-version">v{ext.default_version}</span>
			{/if}
			{#if ext.install_count > 0}
				<span class="ext-installs">{ext.install_count.toLocaleString()} installs</span>
			{/if}
			{#if ext.requires_superuser}
				<span class="ext-superuser-badge" title="Requires superuser">🔒 superuser</span>
			{/if}
		</div>

		<div class="ext-footer-actions">
			{#if ondetails}
				<button class="ext-btn ext-btn-ghost" onclick={() => ondetails?.(ext)} aria-label="View details for {ext.display_name}">
					Details
				</button>
			{/if}
			{#if ext.installed}
				<button
					class="ext-btn ext-btn-danger"
					onclick={() => onuninstall?.(ext)}
					disabled={busy}
					aria-label="Uninstall {ext.display_name}"
				>
					{#if uninstalling}
						<span class="ext-btn-spinner" aria-hidden="true"></span>
					{/if}
					{uninstalling ? 'Removing…' : 'Remove'}
				</button>
			{:else}
				<button
					class="ext-btn ext-btn-primary"
					onclick={() => oninstall?.(ext)}
					disabled={busy}
					aria-label="Install {ext.display_name}"
				>
					{#if installing}
						<span class="ext-btn-spinner" aria-hidden="true"></span>
					{/if}
					{installing ? 'Installing…' : 'Install'}
				</button>
			{/if}
		</div>
	</div>
</div>

<style>
	.ext-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		box-shadow: var(--shadow-sm);
		transition: border-color 150ms ease, box-shadow 150ms ease, transform 150ms ease;
		position: relative;
	}

	.ext-card:hover {
		border-color: var(--border-strong);
		box-shadow: var(--shadow-md);
		transform: translateY(-1px);
	}

	.ext-card.installed {
		border-color: color-mix(in srgb, var(--success) 30%, var(--border));
		background: color-mix(in srgb, var(--success) 2%, var(--surface));
	}

	.ext-card.installed:hover {
		border-color: color-mix(in srgb, var(--success) 50%, var(--border));
	}

	.ext-card-header {
		display: flex;
		align-items: flex-start;
		gap: 10px;
	}

	.ext-cat-icon {
		flex-shrink: 0;
		width: 32px;
		height: 32px;
		border-radius: var(--radius-md);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.875rem;
		color: var(--brand);
	}

	.ext-card.installed .ext-cat-icon {
		background: var(--success-subtle);
		border-color: color-mix(in srgb, var(--success) 25%, transparent);
		color: var(--success);
	}

	.ext-card-meta {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.ext-card-title-row {
		display: flex;
		align-items: center;
		gap: 5px;
	}

	.ext-name {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ext-installed-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--success);
		flex-shrink: 0;
	}

	.ext-curated {
		font-size: 0.625rem;
		color: var(--warning);
		flex-shrink: 0;
	}

	.ext-pkg-name {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-muted);
		background: none;
		border: none;
		padding: 0;
	}

	.ext-desc {
		font-size: 0.75rem;
		color: var(--text-secondary);
		line-height: 1.5;
		margin: 0;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.ext-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.ext-chip {
		font-size: 0.5625rem;
		font-family: var(--font-mono);
		padding: 1px 6px;
		border-radius: var(--radius-xs);
		font-weight: 500;
	}

	.chip-type {
		background: color-mix(in srgb, var(--dv-column) 12%, transparent);
		color: var(--dv-column);
		border: 1px solid color-mix(in srgb, var(--dv-column) 25%, transparent);
	}

	.chip-fn {
		background: color-mix(in srgb, var(--dv-index) 12%, transparent);
		color: var(--dv-index);
		border: 1px solid color-mix(in srgb, var(--dv-index) 25%, transparent);
	}

	.chip-idx {
		background: color-mix(in srgb, var(--dv-relation) 12%, transparent);
		color: var(--dv-relation);
		border: 1px solid color-mix(in srgb, var(--dv-relation) 25%, transparent);
	}

	.ext-card-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding-top: 8px;
		border-top: 1px solid var(--border);
		margin-top: auto;
	}

	.ext-footer-left {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.ext-version {
		font-size: 0.6875rem;
		font-family: var(--font-mono);
		color: var(--text-muted);
	}

	.ext-version.installed {
		color: var(--success);
		font-weight: 600;
	}

	.ext-installs {
		font-size: 0.625rem;
		color: var(--text-muted);
	}

	.ext-superuser-badge {
		font-size: 0.5625rem;
		color: var(--warning);
		background: var(--warning-subtle);
		border: 1px solid color-mix(in srgb, var(--warning) 25%, transparent);
		padding: 1px 5px;
		border-radius: var(--radius-xs);
	}

	.ext-footer-actions {
		display: flex;
		align-items: center;
		gap: 4px;
	}

	.ext-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		font-size: 0.6875rem;
		font-weight: 500;
		border-radius: var(--radius-sm);
		border: 1px solid transparent;
		cursor: pointer;
		transition: background 100ms, color 100ms, border-color 100ms;
	}

	.ext-btn:disabled { opacity: 0.5; cursor: not-allowed; }

	.ext-btn-ghost {
		background: none;
		color: var(--text-muted);
		border-color: var(--border);
	}
	.ext-btn-ghost:hover:not(:disabled) { background: var(--surface-subtle); color: var(--text-secondary); }

	.ext-btn-primary {
		background: var(--brand);
		color: white;
		border-color: var(--brand);
	}
	.ext-btn-primary:hover:not(:disabled) { background: var(--brand-hover); }

	.ext-btn-danger {
		background: none;
		color: var(--error);
		border-color: color-mix(in srgb, var(--error) 35%, transparent);
	}
	.ext-btn-danger:hover:not(:disabled) { background: var(--error-subtle); }

	.ext-btn-spinner {
		width: 10px;
		height: 10px;
		border: 1.5px solid currentColor;
		border-top-color: transparent;
		border-radius: 50%;
		animation: spin 0.6s linear infinite;
		flex-shrink: 0;
	}

	@keyframes spin { to { transform: rotate(360deg); } }
</style>
