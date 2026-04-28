<!-- src/routes/(app)/settings/team/+page.svelte -->
<script lang="ts">
	import { onMount } from 'svelte';
	import {
		listMembers,
		inviteMember,
		updateMemberRole,
		removeMember,
		leaveWorkspace,
		createShareLink,
		listShareLinks,
		revokeShareLink,
		type WorkspaceMember,
		type ShareLink,
		type WorkspaceRole,
		type CreateShareLinkInput,
	} from '$lib/api/teams';
	import { workspace } from '$lib/stores/workspace.svelte';
	import { auth } from '$lib/stores/auth.svelte';
	import { toasts } from '$lib/stores/toasts.svelte';
	import { goto } from '$app/navigation';

	import MemberList        from '$lib/components/team/MemberList.svelte';
	import InviteForm        from '$lib/components/team/InviteForm.svelte';
	import ShareLinkCard     from '$lib/components/team/ShareLinkCard.svelte';
	import CreateShareLinkForm from '$lib/components/team/CreateShareLinkForm.svelte';
	import Button            from '$lib/components/ui/Button.svelte';
	import Badge             from '$lib/components/ui/Badge.svelte';
	import Skeleton          from '$lib/components/ui/Skeleton.svelte';
	import ConfirmDialog     from '$lib/components/ui/ConfirmDialog.svelte';
	import EmptyState        from '$lib/components/ui/EmptyState.svelte';

	// ── State ─────────────────────────────────────────────────────────
	let members       = $state<WorkspaceMember[]>([]);
	let shareLinks    = $state<ShareLink[]>([]);
	let membersLoading  = $state(true);
	let linksLoading    = $state(true);
	let inviting        = $state(false);
	let changingId      = $state<string | null>(null);
	let removingId      = $state<string | null>(null);
	let creatingLink    = $state(false);
	let revokingToken   = $state<string | null>(null);
	let leaveOpen       = $state(false);
	let leaving         = $state(false);
	let showCreateLink  = $state(false);

	// Confirm remove member
	let removeTarget = $state<WorkspaceMember | null>(null);
	let removing     = $state(false);

	// ── Derived ────────────────────────────────────────────────────────
	const wsId       = $derived(workspace.active?.id ?? '');
	const myMember   = $derived(members.find(m => m.user_id === auth.user?.id));
	const myRole     = $derived(myMember?.role ?? 'viewer');
	const canManage  = $derived(myRole === 'owner' || myRole === 'admin');
	const isOwner    = $derived(myRole === 'owner');

	// ── Load ──────────────────────────────────────────────────────────
	async function loadMembers() {
		if (!wsId) return;
		membersLoading = true;
		try {
			const res = await listMembers(wsId);
			members = res.members;
		} catch { toasts.error('Could not load members'); }
		finally { membersLoading = false; }
	}

	async function loadLinks() {
		if (!wsId || !canManage) { linksLoading = false; return; }
		linksLoading = true;
		try {
			const res = await listShareLinks(wsId);
			shareLinks = res.share_links;
		} catch { /* non-fatal */ }
		finally { linksLoading = false; }
	}

	// ── Invite ────────────────────────────────────────────────────────
	async function handleInvite(email: string, role: WorkspaceRole) {
		if (!wsId) return;
		inviting = true;
		try {
			await inviteMember(wsId, { email, role });
			toasts.success(`Invite sent to ${email}`);
			await loadMembers();
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Invite failed');
		} finally {
			inviting = false;
		}
	}

	// ── Role change ───────────────────────────────────────────────────
	async function handleRoleChange(userId: string, role: WorkspaceRole) {
		if (!wsId) return;
		changingId = userId;
		try {
			await updateMemberRole(wsId, userId, { role });
			members = members.map(m => m.user_id === userId ? { ...m, role } : m);
			toasts.success('Role updated');
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Role change failed');
		} finally {
			changingId = null;
		}
	}

	// ── Remove member ─────────────────────────────────────────────────
	async function handleRemoveConfirm() {
		if (!wsId || !removeTarget) return;
		removing = true;
		try {
			await removeMember(wsId, removeTarget.user_id);
			members = members.filter(m => m.user_id !== removeTarget!.user_id);
			toasts.success('Member removed');
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Remove failed');
		} finally {
			removing = false;
			removeTarget = null;
		}
	}

	// ── Leave workspace ───────────────────────────────────────────────
	async function handleLeave() {
		if (!wsId) return;
		leaving = true;
		try {
			await leaveWorkspace(wsId);
			toasts.info('You have left the workspace');
			await goto('/dashboard');
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Could not leave workspace');
		} finally {
			leaving = false;
			leaveOpen = false;
		}
	}

	// ── Share links ───────────────────────────────────────────────────
	async function handleCreateLink(input: CreateShareLinkInput) {
		if (!wsId) return;
		creatingLink = true;
		try {
			const link = await createShareLink(wsId, input);
			shareLinks = [link, ...shareLinks];
			showCreateLink = false;
			toasts.success('Share link created');
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Create link failed');
		} finally {
			creatingLink = false;
		}
	}

	async function handleRevokeLink(token: string) {
		if (!wsId) return;
		revokingToken = token;
		try {
			await revokeShareLink(wsId, token);
			shareLinks = shareLinks.filter(l => l.token !== token);
			toasts.success('Share link revoked');
		} catch (e: unknown) {
			toasts.error((e as Error)?.message ?? 'Revoke failed');
		} finally {
			revokingToken = null;
		}
	}

	onMount(() => {
		loadMembers();
		loadLinks();
	});

	// Re-load when workspace changes
	$effect(() => {
		if (wsId) {
			loadMembers();
			loadLinks();
		}
	});
</script>

<svelte:head>
	<title>Team — Settings — Calyphant</title>
</svelte:head>

<div class="settings-page">
	<!-- Header -->
	<div class="sp-header-row">
		<div class="sp-header">
			<h2 class="sp-title">Team</h2>
			<p class="sp-desc">Manage members, roles, and share links for
				<strong>{workspace.active?.name ?? 'your workspace'}</strong>.
			</p>
		</div>

		{#if myMember}
			<div class="team-my-role">
				<span class="team-my-role-label">Your role:</span>
				<Badge variant={myRole === 'owner' ? 'pulse' : myRole === 'admin' ? 'brand' : myRole === 'editor' ? 'success' : 'neutral'}>
					{myRole}
				</Badge>
			</div>
		{/if}
	</div>

	<!-- Members section -->
	<section class="sp-section">
		<div class="sp-section-hd">
			<h3 class="sp-section-title">
				Members
				{#if !membersLoading}
					<span class="sp-count">{members.length}</span>
				{/if}
			</h3>
		</div>

		<MemberList
			{members}
			loading={membersLoading}
			currentRole={myRole}
			onChangeRole={canManage ? handleRoleChange : undefined}
			onRemove={canManage ? (id) => { removeTarget = members.find(m => m.user_id === id) ?? null; } : undefined}
			{changingId}
			{removingId}
		/>
	</section>

	<!-- Invite section -->
	{#if canManage}
		<section class="sp-section">
			<h3 class="sp-section-title">Invite Member</h3>
			<InviteForm onInvite={handleInvite} loading={inviting} />
		</section>
	{/if}

	<!-- Share links section -->
	{#if canManage}
		<section class="sp-section">
			<div class="sp-section-hd">
				<h3 class="sp-section-title">
					Share Links
					{#if !linksLoading}
						<span class="sp-count">{shareLinks.length}</span>
					{/if}
				</h3>
				<Button
					variant="secondary"
					size="sm"
					onclick={() => (showCreateLink = !showCreateLink)}
					aria-pressed={showCreateLink}
				>
					<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
						fill="none" stroke="currentColor" stroke-width="2.5"
						stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<line x1="12" y1="5" x2="12" y2="19"/>
						<line x1="5" y1="12" x2="19" y2="12"/>
					</svg>
					New link
				</Button>
			</div>

			<p class="sp-section-note">
				Share links let anyone view the workspace without an account (read-only).
			</p>

			{#if showCreateLink}
				<div class="team-create-link-form">
					<CreateShareLinkForm
						onCreate={handleCreateLink}
						loading={creatingLink}
						onCancel={() => (showCreateLink = false)}
					/>
				</div>
			{/if}

			{#if linksLoading}
				{#each Array(2) as _, i (i)}
					<div class="sl-skeleton">
						<div class="sl-sk-top">
							<Skeleton width="40%" height="13px" />
							<Skeleton width="80px" height="18px" radius="999px" />
						</div>
						<Skeleton height="34px" radius="var(--radius-md)" />
						<div class="sl-sk-bottom">
							<Skeleton width="60px" height="11px" />
							<Skeleton width="80px" height="11px" />
						</div>
					</div>
				{/each}

			{:else if shareLinks.length === 0}
				<EmptyState
					title="No share links"
					description="Create a read-only share link for external stakeholders."
				>
					{#snippet icon()}
						<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24"
							fill="none" stroke="currentColor" stroke-width="1.5"
							stroke-linecap="round" stroke-linejoin="round">
							<circle cx="18" cy="5" r="3"/>
							<circle cx="6" cy="12" r="3"/>
							<circle cx="18" cy="19" r="3"/>
							<line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
							<line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
						</svg>
					{/snippet}
				</EmptyState>

			{:else}
				<div class="team-links-list">
					{#each shareLinks as link (link.id)}
						<ShareLinkCard
							{link}
							onRevoke={handleRevokeLink}
							revoking={revokingToken === link.token}
						/>
					{/each}
				</div>
			{/if}
		</section>
	{/if}

	<!-- Danger zone -->
	{#if !isOwner}
		<section class="sp-section sp-danger-section">
			<h3 class="sp-section-title sp-danger-title">Danger Zone</h3>
			<div class="sp-danger-card">
				<div class="sp-danger-desc">
					<strong>Leave workspace</strong>
					<p>You will lose access to all connections and data in this workspace.</p>
				</div>
				<Button variant="danger" onclick={() => (leaveOpen = true)}>
					Leave workspace
				</Button>
			</div>
		</section>
	{/if}
</div>

<!-- Confirm remove member -->
<ConfirmDialog
	open={removeTarget !== null}
	title="Remove member?"
	description="This will remove {removeTarget?.user_id ?? 'the member'} from the workspace immediately. They will lose all access."
	confirmLabel="Remove member"
	loading={removing}
	onconfirm={handleRemoveConfirm}
	oncancel={() => (removeTarget = null)}
/>

<!-- Confirm leave workspace -->
<ConfirmDialog
	open={leaveOpen}
	title="Leave workspace?"
	description="You will lose access to all connections and data. If you're the only admin, consider transferring ownership first."
	confirmLabel="Leave workspace"
	loading={leaving}
	onconfirm={handleLeave}
	oncancel={() => (leaveOpen = false)}
/>

<style>
	.settings-page {
		padding: 32px;
		max-width: 720px;
		display: flex;
		flex-direction: column;
		gap: 32px;
	}

	.sp-header-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}

	.sp-header { display: flex; flex-direction: column; gap: 4px; flex: 1; }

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
		line-height: 1.5;
	}

	.sp-desc strong { color: var(--text-secondary); font-weight: 600; }

	.team-my-role {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px 12px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		flex-shrink: 0;
	}

	.team-my-role-label {
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	/* Section */
	.sp-section { display: flex; flex-direction: column; gap: 14px; }

	.sp-section-hd {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}

	.sp-section-title {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-secondary);
		margin: 0;
		padding-bottom: 0;
		display: flex;
		align-items: center;
		gap: 7px;
	}

	/* Separate border version for sections that have title only */
	.sp-section > .sp-section-title {
		padding-bottom: 8px;
		border-bottom: 1px solid var(--border);
	}

	.sp-count {
		font-size: 0.625rem;
		font-family: var(--font-mono);
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 6px;
		color: var(--text-muted);
		line-height: 1.8;
	}

	.sp-section-note {
		font-size: 0.75rem;
		color: var(--text-muted);
		margin: 0;
		line-height: 1.5;
	}

	/* Create link form box */
	.team-create-link-form {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 16px;
		animation: fade-in-up 180ms var(--ease-out);
	}

	/* Share links list */
	.team-links-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	/* Share link skeleton */
	.sl-skeleton {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.sl-sk-top,
	.sl-sk-bottom {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	/* Danger zone */
	.sp-danger-section { gap: 12px; }

	.sp-danger-title {
		color: var(--error);
		border-bottom: 1px solid color-mix(in srgb, var(--error) 25%, transparent);
		padding-bottom: 8px;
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
		.sp-header-row { flex-direction: column; }
		.sp-danger-card { flex-direction: column; }
	}
</style>
