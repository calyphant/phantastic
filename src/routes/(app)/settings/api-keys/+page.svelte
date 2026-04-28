<!-- src/routes/(app)/settings/api-keys/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { listApiKeys, createApiKey, revokeApiKey, type ApiKey, type CreatedApiKey } from '$lib/api/auth';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { formatRelativeTime, formatDate } from '$lib/utils/format';
	import { copyToClipboard } from '$lib/utils/clipboard';
	import Button from '$lib/components/ui/Button.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import CodeBlock from '$lib/components/ui/CodeBlock.svelte';
	import EmptyState from '$lib/components/ui/EmptyState.svelte';

	let apiKeys     = $state<ApiKey[]>([]);
	let loading     = $state(true);

	// Create form
	let showCreate  = $state(false);
	let newName     = $state('');
	let newExpiry   = $state<'never' | '30d' | '90d' | '1y'>('never');
	let creating    = $state(false);
	let createdKey  = $state<CreatedApiKey | null>(null);

	// Revoke
	let revokeTarget = $state<ApiKey | null>(null);
	let revoking     = $state(false);

	async function load() {
		loading = true;
		try {
			const res = await listApiKeys();
			apiKeys = res.api_keys;
		} catch { toasts.error('Could not load API keys'); }
		finally { loading = false; }
	}

	async function handleCreate() {
		if (!newName.trim()) return;
		creating = true;
		try {
			let expiresAt: string | undefined;
			if (newExpiry !== 'never') {
				const days = newExpiry === '30d' ? 30 : newExpiry === '90d' ? 90 : 365;
				const expiresAtDate = new Date(Date.now() + days * 86400000);
				expiresAt = expiresAtDate.toISOString();
			}
			const result = await createApiKey({ name: newName.trim(), expires_at: expiresAt });
			createdKey = result;
			apiKeys = [result, ...apiKeys];
			newName = '';
			showCreate = false;
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Create failed');
		} finally {
			creating = false;
		}
	}

	async function handleRevoke() {
		if (!revokeTarget) return;
		revoking = true;
		try {
			await revokeApiKey(revokeTarget.id);
			apiKeys = apiKeys.filter(k => k.id !== revokeTarget!.id);
			toasts.success('API key revoked');
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Revoke failed');
		} finally {
			revoking = false;
			revokeTarget = null;
		}
	}

	async function copyKey(key: string) {
		await copyToClipboard(key);
		toasts.success('API key copied');
	}

	onMount(load);
</script>

<svelte:head>
	<title>API Keys — Settings — Calyphant</title>
</svelte:head>

<div class="settings-page">
	<div class="sp-header-row">
		<div class="sp-header">
			<h2 class="sp-title">API Keys</h2>
			<p class="sp-desc">Manage API keys for programmatic access to the Calyphant API.</p>
		</div>
		<Button variant="primary" onclick={() => (showCreate = !showCreate)}>
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="12" y1="5" x2="12" y2="19"/>
				<line x1="5" y1="12" x2="19" y2="12"/>
			</svg>
			New key
		</Button>
	</div>

	<!-- Create form -->
	{#if showCreate}
		<div class="ak-create-form">
			<h3 class="ak-create-title">Create API key</h3>
			<div class="ak-form-fields">
				<div class="ak-field">
					<label class="label" for="key-name">Key name</label>
					<!-- svelte-ignore a11y_autofocus -->
					<input
						id="key-name"
						type="text"
						class="input"
						placeholder="e.g. CI/CD pipeline"
						bind:value={newName}
						onkeydown={(e) => e.key === 'Enter' && handleCreate()}
						autofocus
					/>
				</div>
				<div class="ak-field">
					<label class="label" for="key-expiry">Expiry</label>
					<select id="key-expiry" class="input" bind:value={newExpiry}>
						<option value="never">Never</option>
						<option value="30d">30 days</option>
						<option value="90d">90 days</option>
						<option value="1y">1 year</option>
					</select>
				</div>
			</div>
			<div class="ak-form-actions">
				<Button variant="ghost" onclick={() => (showCreate = false)}>Cancel</Button>
				<Button variant="primary" loading={creating} disabled={!newName.trim()} onclick={handleCreate}>
					Create key
				</Button>
			</div>
		</div>
	{/if}

	<!-- Created key reveal -->
	{#if createdKey}
		<div class="ak-reveal" role="alert">
			<div class="ak-reveal-header">
				<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
					fill="none" stroke="currentColor" stroke-width="2"
					stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<circle cx="12" cy="12" r="10"/>
					<line x1="12" y1="8" x2="12" y2="12"/>
					<line x1="12" y1="16" x2="12.01" y2="16"/>
				</svg>
				<strong>Save your API key — it won't be shown again.</strong>
			</div>
			<div class="ak-reveal-key">
				<code class="ak-key-text">{createdKey.key}</code>
				<button class="ak-copy-btn" onclick={() => copyKey(createdKey!.key)} aria-label="Copy API key">
					<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
						<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
					</svg>
					Copy
				</button>
			</div>
			<button class="ak-reveal-dismiss" onclick={() => (createdKey = null)}>
				I've saved it, dismiss
			</button>
		</div>
	{/if}

	<!-- Key list -->
	<section class="sp-section">
		{#if loading}
			{#each Array(3) as _, i (i)}
				<div class="ak-skeleton">
					<Skeleton width="50%" height="13px" />
					<Skeleton width="35%" height="11px" />
				</div>
			{/each}

		{:else if apiKeys.length === 0}
			<EmptyState
				title="No API keys"
				description="Create an API key to authenticate programmatic access."
			>
				{#snippet icon()}
					<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="1.5"
						stroke-linecap="round" stroke-linejoin="round">
						<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
						<path d="M7 11V7a5 5 0 0 1 10 0v4"/>
					</svg>
				{/snippet}
			</EmptyState>

		{:else}
			<div class="ak-list">
				{#each apiKeys as key (key.id)}
					<div class="ak-item">
						<div class="ak-item-left">
							<div class="ak-item-name-row">
								<span class="ak-item-name">{key.name}</span>
								{#if key.expires_at && new Date(key.expires_at) < new Date()}
									<Badge variant="error">Expired</Badge>
								{:else if key.expires_at}
									<Badge variant="warning">Expires {formatDate(key.expires_at)}</Badge>
								{:else}
									<Badge variant="success">No expiry</Badge>
								{/if}
							</div>
							<div class="ak-item-meta">
								<code class="ak-item-preview">{key.preview}</code>
								<span class="ak-item-sep">·</span>
								<span>Created {formatRelativeTime(key.created_at)}</span>
								{#if key.last_used_at}
									<span class="ak-item-sep">·</span>
									<span>Last used {formatRelativeTime(key.last_used_at)}</span>
								{:else}
									<span class="ak-item-sep">·</span>
									<span class="ak-item-unused">Never used</span>
								{/if}
							</div>
						</div>
						<Button
							variant="danger-ghost"
							size="sm"
							onclick={() => (revokeTarget = key)}
						>
							Revoke
						</Button>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Usage example -->
	<section class="sp-section">
		<h3 class="sp-section-title">Usage</h3>
		<CodeBlock
			code={`curl -H "Authorization: Bearer <your-api-key>" \\
  https://api.calyphant.com/api/v1/connections`}
			language="bash"
			showCopy
			maxHeight="100px"
		/>
	</section>
</div>

<ConfirmDialog
	open={revokeTarget !== null}
	title="Revoke API key?"
	description="This will immediately invalidate the key. Any services using it will lose access."
	confirmLabel="Revoke key"
	loading={revoking}
	onconfirm={handleRevoke}
	oncancel={() => (revokeTarget = null)}
/>

<style>
	.settings-page {
		padding: 32px;
		max-width: 680px;
		display: flex;
		flex-direction: column;
		gap: 28px;
	}

	.sp-header-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}

	.sp-header { display: flex; flex-direction: column; gap: 4px; }

	.sp-title {
		font-size: 1.125rem;
		font-weight: 700;
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--text-primary);
	}

	.sp-desc {
		font-size: 0.8125rem;
		color: var(--text-muted);
		margin: 0;
	}

	.sp-section { display: flex; flex-direction: column; gap: 14px; }

	.sp-section-title {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-secondary);
		margin: 0;
		padding-bottom: 8px;
		border-bottom: 1px solid var(--border);
	}

	/* Create form */
	.ak-create-form {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
		animation: fade-in-up 200ms var(--ease-out);
	}

	.ak-create-title {
		font-size: 0.875rem;
		font-weight: 600;
		margin: 0;
		color: var(--text-primary);
	}

	.ak-form-fields {
		display: grid;
		grid-template-columns: 1fr 160px;
		gap: 12px;
	}

	.ak-field { display: flex; flex-direction: column; gap: 5px; }

	.ak-form-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}

	/* Reveal */
	.ak-reveal {
		background: color-mix(in srgb, var(--success) 5%, var(--surface));
		border: 1px solid color-mix(in srgb, var(--success) 30%, transparent);
		border-radius: var(--radius-lg);
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		animation: fade-in-up 200ms var(--ease-out);
	}

	.ak-reveal-header {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.8125rem;
		color: var(--success);
	}

	.ak-reveal-key {
		display: flex;
		align-items: center;
		gap: 8px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 10px 12px;
	}

	.ak-key-text {
		flex: 1;
		font-family: var(--font-mono);
		font-size: 0.75rem;
		color: var(--text-primary);
		background: none;
		border: none;
		padding: 0;
		word-break: break-all;
	}

	.ak-copy-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		background: var(--brand-subtle);
		color: var(--brand);
		border: 1px solid color-mix(in srgb, var(--brand) 30%, transparent);
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-size: 0.6875rem;
		font-weight: 500;
		flex-shrink: 0;
		transition: background 100ms;
	}
	.ak-copy-btn:hover { background: var(--brand); color: white; }

	.ak-reveal-dismiss {
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		font-size: 0.75rem;
		color: var(--text-muted);
		text-align: left;
		transition: color 80ms;
	}
	.ak-reveal-dismiss:hover { color: var(--text-primary); }

	/* Key list */
	.ak-list {
		display: flex;
		flex-direction: column;
		gap: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
	}

	.ak-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 14px 16px;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		transition: background 80ms;
	}

	.ak-item:last-child { border-bottom: none; }
	.ak-item:hover { background: var(--surface-subtle); }

	.ak-item-left {
		display: flex;
		flex-direction: column;
		gap: 5px;
		flex: 1;
		min-width: 0;
	}

	.ak-item-name-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.ak-item-name {
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--text-primary);
	}

	.ak-item-meta {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 0.6875rem;
		color: var(--text-muted);
		flex-wrap: wrap;
	}

	.ak-item-preview {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		background: none;
		border: none;
		padding: 0;
		color: var(--text-muted);
	}

	.ak-item-sep { color: var(--border-strong); }
	.ak-item-unused { color: var(--warning); }

	/* Skeleton */
	.ak-skeleton {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 14px 0;
		border-bottom: 1px solid var(--border);
	}

	@media (max-width: 640px) {
		.settings-page { padding: 20px 16px; }
		.ak-form-fields { grid-template-columns: 1fr; }
		.sp-header-row { flex-direction: column; }
	}
</style>
