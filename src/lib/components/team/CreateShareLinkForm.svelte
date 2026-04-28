<!-- src/lib/components/team/CreateShareLinkForm.svelte -->
<script lang="ts">
	import type { CreateShareLinkInput } from '$lib/api/teams';
	import Button from '$lib/components/ui/Button.svelte';

	interface Props {
		onCreate: (input: CreateShareLinkInput) => Promise<void>;
		loading?: boolean;
		onCancel?: () => void;
	}

	let { onCreate, loading = false, onCancel }: Props = $props();

	let label      = $state('');
	let expiry     = $state<'never' | '7d' | '30d' | '90d'>('30d');
	let maxUses    = $state<'unlimited' | '10' | '50' | '100'>('unlimited');
	let error      = $state('');

	async function handleCreate() {
		error = '';
		if (!label.trim()) { error = 'A label is required.'; return; }

		const input: CreateShareLinkInput = {
			label: label.trim(),
			expires_in_days: expiry === 'never' ? undefined
				: expiry === '7d' ? 7
				: expiry === '30d' ? 30
				: 90,
			max_uses: maxUses === 'unlimited' ? undefined : Number(maxUses),
		};

		await onCreate(input);
		label   = '';
		expiry  = '30d';
		maxUses = 'unlimited';
	}
</script>

<div class="csl-form">
	<div class="csl-fields">
		<div class="csl-field csl-field-label">
			<label class="label" for="sl-label">Label</label>
			<input
				id="sl-label"
				type="text"
				class="input"
				class:input-error={!!error}
				placeholder="e.g. Client preview"
				bind:value={label}
				disabled={loading}
				onkeydown={(e) => e.key === 'Enter' && handleCreate()}
			/>
			{#if error}
				<p class="field-error">{error}</p>
			{/if}
		</div>

		<div class="csl-field">
			<label class="label" for="sl-expiry">Expires</label>
			<select id="sl-expiry" class="input" bind:value={expiry} disabled={loading}>
				<option value="7d">7 days</option>
				<option value="30d">30 days</option>
				<option value="90d">90 days</option>
				<option value="never">Never</option>
			</select>
		</div>

		<div class="csl-field">
			<label class="label" for="sl-uses">Max uses</label>
			<select id="sl-uses" class="input" bind:value={maxUses} disabled={loading}>
				<option value="unlimited">Unlimited</option>
				<option value="10">10</option>
				<option value="50">50</option>
				<option value="100">100</option>
			</select>
		</div>
	</div>

	<div class="csl-note">
		<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
			fill="none" stroke="currentColor" stroke-width="2"
			stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<circle cx="12" cy="12" r="10"/>
			<line x1="12" y1="8" x2="12" y2="12"/>
			<line x1="12" y1="16" x2="12.01" y2="16"/>
		</svg>
		Share links grant <strong>read-only (viewer)</strong> access — no account required.
	</div>

	<div class="csl-actions">
		{#if onCancel}
			<Button variant="ghost" onclick={onCancel} disabled={loading}>Cancel</Button>
		{/if}
		<Button
			variant="primary"
			{loading}
			disabled={!label.trim()}
			onclick={handleCreate}
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2.5"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<line x1="12" y1="5" x2="12" y2="19"/>
				<line x1="5" y1="12" x2="19" y2="12"/>
			</svg>
			{loading ? 'Creating…' : 'Create link'}
		</Button>
	</div>
</div>

<style>
	.csl-form {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.csl-fields {
		display: grid;
		grid-template-columns: 1fr 140px 140px;
		gap: 10px;
		align-items: end;
	}

	.csl-field {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.csl-note {
		display: flex;
		align-items: flex-start;
		gap: 7px;
		font-size: 0.75rem;
		color: var(--text-muted);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		padding: 8px 12px;
		line-height: 1.5;
	}

	.csl-note svg { flex-shrink: 0; margin-top: 1px; color: var(--info); }
	.csl-note strong { color: var(--text-secondary); font-weight: 600; }

	.csl-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}

	@media (max-width: 600px) {
		.csl-fields {
			grid-template-columns: 1fr;
		}
	}
</style>
