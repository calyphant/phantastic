<!-- src/lib/components/extensions/ExtensionDetailDrawer.svelte -->
<script lang="ts">
	import type { Extension } from '$lib/api/extensions';
	import Badge from '$lib/components/ui/Badge.svelte';
	import InstalledBadge from './InstalledBadge.svelte';
	import Button from '$lib/components/ui/Button.svelte';

	interface Props {
		extension: Extension | null;
		onclose: () => void;
		oninstall?: (ext: Extension) => void;
		onuninstall?: (ext: Extension) => void;
		installing?: boolean;
		uninstalling?: boolean;
	}

	let {
		extension: ext,
		onclose,
		oninstall,
		onuninstall,
		installing = false,
		uninstalling = false,
	}: Props = $props();

	const busy = $derived(installing || uninstalling);

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') onclose();
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if ext}
	<div class="drawer-backdrop" onclick={onclose} aria-hidden="true" role="presentation"></div>

	<aside
		class="ext-drawer"
		aria-label="Extension details: {ext.display_name}"
	>
		<!-- Header -->
		<div class="ed-header">
			<div class="ed-header-left">
				<div class="ed-icon" aria-hidden="true">
					{#if ext.category === 'ai'}✦
					{:else if ext.category === 'geospatial'}◎
					{:else if ext.category === 'search'}⊕
					{:else if ext.category === 'security'}⊗
					{:else}◈{/if}
				</div>
				<div class="ed-title-group">
					<div class="ed-name-row">
						<h2 class="ed-name">{ext.display_name}</h2>
						{#if ext.installed}
							<InstalledBadge version={ext.installed_version} />
						{/if}
					</div>
					<code class="ed-pkg">{ext.name}</code>
				</div>
			</div>
			<button class="ed-close" onclick={onclose} aria-label="Close details">
				<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2.5"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<line x1="18" y1="6" x2="6" y2="18"/>
					<line x1="6" y1="6" x2="18" y2="18"/>
				</svg>
			</button>
		</div>

		<!-- Body -->
		<div class="ed-body">
			<p class="ed-description">{ext.description}</p>

			<!-- Meta grid -->
			<div class="ed-meta-grid">
				<div class="ed-meta-item">
					<span class="ed-meta-label">Category</span>
					<Badge variant="neutral">{ext.category.replace('_', ' ')}</Badge>
				</div>
				<div class="ed-meta-item">
					<span class="ed-meta-label">Version</span>
					<span class="ed-meta-val mono">{ext.installed_version ?? ext.default_version}</span>
				</div>
				<div class="ed-meta-item">
					<span class="ed-meta-label">Installs</span>
					<span class="ed-meta-val">{ext.install_count.toLocaleString()}</span>
				</div>
				<div class="ed-meta-item">
					<span class="ed-meta-label">Superuser</span>
					<span class="ed-meta-val">{ext.requires_superuser ? 'Required' : 'Not required'}</span>
				</div>
			</div>

			<!-- Adds: types -->
			{#if ext.adds_types.length > 0}
				<div class="ed-section">
					<h3 class="ed-section-title">Data Types</h3>
					<div class="ed-chips">
						{#each ext.adds_types as t (t)}
							<code class="ed-chip chip-type">{t}</code>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Adds: functions -->
			{#if ext.adds_functions.length > 0}
				<div class="ed-section">
					<h3 class="ed-section-title">Functions</h3>
					<div class="ed-chips">
						{#each ext.adds_functions as f (f)}
							<code class="ed-chip chip-fn">{f}()</code>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Adds: index methods -->
			{#if ext.adds_index_methods.length > 0}
				<div class="ed-section">
					<h3 class="ed-section-title">Index Methods</h3>
					<div class="ed-chips">
						{#each ext.adds_index_methods as m (m)}
							<code class="ed-chip chip-idx">{m}</code>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Docs link -->
			{#if ext.docs_url}
				<a href={ext.docs_url} target="_blank" rel="noopener noreferrer" class="ed-docs-link">
					<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
						<polyline points="15 3 21 3 21 9"/>
						<line x1="10" y1="14" x2="21" y2="3"/>
					</svg>
					View documentation
				</a>
			{/if}
		</div>

		<!-- Footer actions -->
		<div class="ed-footer">
			{#if ext.installed}
				<Button
					variant="danger-ghost"
					loading={uninstalling}
					disabled={busy}
					onclick={() => onuninstall?.(ext!)}
				>
					{uninstalling ? 'Removing…' : 'Remove extension'}
				</Button>
			{:else}
				{#if ext.requires_superuser}
					<p class="ed-superuser-note">
						⚠ Requires superuser privileges to install.
					</p>
				{/if}
				<Button
					variant="primary"
					loading={installing}
					disabled={busy}
					onclick={() => oninstall?.(ext!)}
				>
					{installing ? 'Installing…' : 'Install extension'}
				</Button>
			{/if}
		</div>
	</aside>
{/if}

<style>
	.drawer-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.4);
		z-index: calc(var(--z-modal) - 1);
		backdrop-filter: blur(2px);
		animation: fade-in 150ms var(--ease-out);
	}

	.ext-drawer {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		width: min(420px, 100dvw);
		background: var(--surface);
		border-left: 1px solid var(--border);
		box-shadow: var(--shadow-xl);
		z-index: var(--z-modal);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		animation: slide-in-right 200ms var(--ease-out);
	}

	/* Header */
	.ed-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		padding: 20px 20px 16px;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.ed-header-left {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		flex: 1;
		min-width: 0;
	}

	.ed-icon {
		flex-shrink: 0;
		width: 40px;
		height: 40px;
		border-radius: var(--radius-lg);
		background: var(--brand-subtle);
		color: var(--brand);
		border: 1px solid color-mix(in srgb, var(--brand) 25%, transparent);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 1.125rem;
	}

	.ed-title-group {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.ed-name-row {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.ed-name {
		font-size: 1rem;
		font-weight: 700;
		margin: 0;
		letter-spacing: -0.01em;
		color: var(--text-primary);
	}

	.ed-pkg {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-muted);
		background: none;
		border: none;
		padding: 0;
	}

	.ed-close {
		background: none;
		border: none;
		padding: 4px;
		cursor: pointer;
		color: var(--text-muted);
		border-radius: var(--radius-md);
		display: flex;
		flex-shrink: 0;
		transition: color 100ms, background 100ms;
	}
	.ed-close:hover { color: var(--text-primary); background: var(--surface-subtle); }

	/* Body */
	.ed-body {
		flex: 1;
		overflow-y: auto;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.ed-description {
		font-size: 0.875rem;
		color: var(--text-secondary);
		line-height: 1.6;
		margin: 0;
	}

	.ed-meta-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}

	.ed-meta-item {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.ed-meta-label {
		font-size: 0.625rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.ed-meta-val {
		font-size: 0.8125rem;
		color: var(--text-primary);
	}

	.ed-meta-val.mono {
		font-family: var(--font-mono);
	}

	.ed-section { display: flex; flex-direction: column; gap: 8px; }

	.ed-section-title {
		font-size: 0.6875rem;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-muted);
		margin: 0;
	}

	.ed-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
	}

	.ed-chip {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		padding: 2px 8px;
		border-radius: var(--radius-sm);
		background: none;
		border: 1px solid var(--border);
	}

	.chip-type { color: var(--dv-column); border-color: color-mix(in srgb, var(--dv-column) 30%, transparent); background: color-mix(in srgb, var(--dv-column) 8%, transparent); }
	.chip-fn   { color: var(--dv-index);  border-color: color-mix(in srgb, var(--dv-index) 30%, transparent);  background: color-mix(in srgb, var(--dv-index) 8%, transparent); }
	.chip-idx  { color: var(--dv-relation); border-color: color-mix(in srgb, var(--dv-relation) 30%, transparent); background: color-mix(in srgb, var(--dv-relation) 8%, transparent); }

	.ed-docs-link {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 0.8125rem;
		color: var(--brand);
		text-decoration: none;
		transition: opacity 100ms;
	}
	.ed-docs-link:hover { opacity: 0.75; }

	/* Footer */
	.ed-footer {
		padding: 16px 20px;
		border-top: 1px solid var(--border);
		flex-shrink: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.ed-superuser-note {
		font-size: 0.75rem;
		color: var(--warning);
		background: var(--warning-subtle);
		border: 1px solid color-mix(in srgb, var(--warning) 25%, transparent);
		border-radius: var(--radius-md);
		padding: 7px 10px;
		margin: 0;
	}
</style>
