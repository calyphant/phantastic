<!-- src/routes/(app)/settings/profile/+page.svelte -->
<script lang="ts">
	import { auth } from '$lib/stores/auth.svelte';
	import { updateMe, deleteMe } from '$lib/api/auth';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { goto } from '$app/navigation';
	import Button from '$lib/components/ui/Button.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';

	let fullName  = $state(auth.user?.full_name ?? '');
	let saving    = $state(false);
	let deleteOpen = $state(false);
	let deleting   = $state(false);

	const tierColors: Record<string, 'neutral' | 'brand' | 'success' | 'pulse'> = {
		free:       'neutral',
		pro:        'brand',
		team:       'success',
		enterprise: 'pulse',
	};

	async function handleSave() {
		saving = true;
		try {
			const updated = await updateMe({ full_name: fullName.trim() || undefined });
			auth.setUser(updated);
			toasts.success('Profile updated');
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Update failed');
		} finally {
			saving = false;
		}
	}

	async function handleDeleteAccount() {
		deleting = true;
		try {
			await deleteMe();
			auth.logout();
			toasts.info('Account deleted');
			await goto('/login');
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Delete failed');
		} finally {
			deleting = false;
			deleteOpen = false;
		}
	}

	const initials = $derived(
		auth.user?.full_name
			? auth.user.full_name.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase()
			: auth.user?.email[0].toUpperCase() ?? '?'
	);
</script>

<svelte:head>
	<title>Profile — Settings — Calyphant</title>
</svelte:head>

<div class="settings-page">
	<div class="sp-header">
		<h2 class="sp-title">Profile</h2>
		<p class="sp-desc">Manage your personal account details.</p>
	</div>

	<!-- Avatar + tier -->
	<section class="sp-section">
		<div class="sp-avatar-row">
			<div class="sp-avatar" aria-hidden="true">{initials}</div>
			<div class="sp-avatar-info">
				<span class="sp-avatar-name">{auth.user?.full_name ?? auth.user?.email ?? '—'}</span>
				<div class="sp-avatar-badges">
					{#if auth.user?.tier}
						<Badge variant={tierColors[auth.user.tier] ?? 'neutral'}>
							{auth.user.tier}
						</Badge>
					{/if}
					{#if auth.user?.is_verified}
						<Badge variant="success">Verified</Badge>
					{:else}
						<Badge variant="warning">Unverified</Badge>
					{/if}
				</div>
			</div>
		</div>
	</section>

	<!-- Edit form -->
	<section class="sp-section">
		<h3 class="sp-section-title">Personal Information</h3>
		<div class="sp-form">
			<div class="sp-field">
				<label class="label" for="full-name">Full name</label>
				<input
					id="full-name"
					type="text"
					class="input"
					placeholder="Your name"
					bind:value={fullName}
					autocomplete="name"
				/>
			</div>

			<div class="sp-field">
				<label class="label" for="email">Email address</label>
				<input
					id="email"
					type="email"
					class="input"
					value={auth.user?.email ?? ''}
					disabled
					aria-describedby="email-hint"
				/>
				<p class="sp-field-hint" id="email-hint">Email cannot be changed here.</p>
			</div>

			<div class="sp-field">
				<label class="label" for="user-id">User ID</label>
				<input id="user-id" type="text" class="input input-mono" value={auth.user?.id ?? ''} disabled readonly />
			</div>

			<div class="sp-field">
				<label class="label" for="member-since">Member since</label>
				<input
					id="member-since"
					type="text"
					class="input"
					value={auth.user?.created_at ? new Date(auth.user.created_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '—'}
					disabled
					readonly
				/>
			</div>

			<div class="sp-actions">
				<Button variant="primary" loading={saving} onclick={handleSave} disabled={!fullName.trim()}>
					Save changes
				</Button>
			</div>
		</div>
	</section>

	<!-- Danger zone -->
	<section class="sp-section sp-danger-section">
		<h3 class="sp-section-title sp-danger-title">Danger Zone</h3>
		<div class="sp-danger-card">
			<div class="sp-danger-desc">
				<strong>Delete account</strong>
				<p>Permanently delete your account and all associated data. This is irreversible.</p>
			</div>
			<Button variant="danger" onclick={() => (deleteOpen = true)}>
				Delete my account
			</Button>
		</div>
	</section>
</div>

<ConfirmDialog
	open={deleteOpen}
	title="Delete your account?"
	description="This will permanently remove your account, all connections, migrations, and backups. This cannot be undone."
	confirmLabel="Delete account"
	loading={deleting}
	onconfirm={handleDeleteAccount}
	oncancel={() => (deleteOpen = false)}
/>

<style>
	.settings-page {
		padding: 32px;
		max-width: 560px;
		display: flex;
		flex-direction: column;
		gap: 32px;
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

	.sp-section {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.sp-section-title {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-secondary);
		margin: 0;
		padding-bottom: 8px;
		border-bottom: 1px solid var(--border);
	}

	/* Avatar */
	.sp-avatar-row {
		display: flex;
		align-items: center;
		gap: 16px;
	}

	.sp-avatar {
		width: 56px;
		height: 56px;
		border-radius: 50%;
		background: var(--brand-subtle);
		color: var(--brand);
		border: 2px solid color-mix(in srgb, var(--brand) 25%, transparent);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 1.125rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.sp-avatar-info {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.sp-avatar-name {
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.sp-avatar-badges {
		display: flex;
		gap: 5px;
	}

	/* Form */
	.sp-form {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.sp-field {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.sp-field-hint {
		font-size: 0.75rem;
		color: var(--text-muted);
		margin: 0;
	}

	.sp-actions {
		padding-top: 4px;
	}

	/* Danger */
	.sp-danger-section { gap: 12px; }

	.sp-danger-title {
		color: var(--error);
		border-color: color-mix(in srgb, var(--error) 25%, transparent);
	}

	.sp-danger-card {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		padding: 16px;
		background: var(--error-subtle);
		border: 1px solid color-mix(in srgb, var(--error) 25%, transparent);
		border-radius: var(--radius-lg);
	}

	.sp-danger-desc {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.sp-danger-desc strong {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--error);
	}

	.sp-danger-desc p {
		font-size: 0.75rem;
		color: var(--text-muted);
		margin: 0;
		line-height: 1.5;
	}

	@media (max-width: 640px) {
		.settings-page { padding: 20px 16px; }
		.sp-danger-card { flex-direction: column; }
	}
</style>
