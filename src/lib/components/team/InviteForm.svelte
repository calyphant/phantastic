<!-- src/lib/components/team/InviteForm.svelte -->
<script lang="ts">
	import type { WorkspaceRole } from '$lib/api/teams';
	import Button from '$lib/components/ui/Button.svelte';

	interface Props {
		onInvite: (email: string, role: WorkspaceRole) => Promise<void>;
		loading?: boolean;
	}

	let { onInvite, loading = false }: Props = $props();

	let email   = $state('');
	let role    = $state<WorkspaceRole>('editor');
	let error   = $state('');

	const roles: { value: WorkspaceRole; label: string; hint: string }[] = [
		{ value: 'viewer', label: 'Viewer', hint: 'Read-only access' },
		{ value: 'editor', label: 'Editor', hint: 'Can edit tables and run queries' },
		{ value: 'admin',  label: 'Admin',  hint: 'Full access except billing' },
	];

	async function handleSubmit() {
		error = '';
		const trimmed = email.trim().toLowerCase();
		if (!trimmed) { error = 'Email is required.'; return; }
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) { error = 'Enter a valid email address.'; return; }
		await onInvite(trimmed, role);
		email = '';
	}
</script>

<div class="invite-form">
	<div class="invite-fields">
		<div class="invite-email-wrap">
			<label class="label" for="invite-email">Email address</label>
			<input
				id="invite-email"
				type="email"
				class="input"
				class:input-error={!!error}
				placeholder="colleague@company.com"
				bind:value={email}
				disabled={loading}
				autocomplete="email"
				onkeydown={(e) => e.key === 'Enter' && handleSubmit()}
			/>
			{#if error}
				<p class="field-error">{error}</p>
			{/if}
		</div>

		<div class="invite-role-wrap">
			<label class="label" for="invite-role">Role</label>
			<select id="invite-role" class="input" bind:value={role} disabled={loading}>
				{#each roles as r (r.value)}
					<option value={r.value}>{r.label} — {r.hint}</option>
				{/each}
			</select>
		</div>
	</div>

	<div class="invite-actions">
		<Button
			variant="primary"
			{loading}
			disabled={!email.trim()}
			onclick={handleSubmit}
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
				fill="none" stroke="currentColor" stroke-width="2"
				stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
				<polyline points="22,6 12,13 2,6"/>
			</svg>
			{loading ? 'Sending invite…' : 'Send invite'}
		</Button>
	</div>

	<p class="invite-hint">
		An email invite will be sent. The recipient must log in with that address to accept.
	</p>
</div>

<style>
	.invite-form {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.invite-fields {
		display: grid;
		grid-template-columns: 1fr 280px;
		gap: 12px;
		align-items: end;
	}

	.invite-email-wrap,
	.invite-role-wrap {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.invite-actions {
		display: flex;
	}

	.invite-hint {
		font-size: 0.75rem;
		color: var(--text-muted);
		margin: 0;
		line-height: 1.5;
	}

	@media (max-width: 640px) {
		.invite-fields {
			grid-template-columns: 1fr;
		}
	}
</style>
