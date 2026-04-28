<!-- src/lib/components/team/MemberList.svelte -->
<script lang="ts">
	import type { WorkspaceMember, WorkspaceRole } from '$lib/api/teams';
	import RoleBadge from './RoleBadge.svelte';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import { formatRelativeTime } from '$lib/utils/format';
	import { auth } from '$lib/stores/auth.svelte';

	interface Props {
		members: WorkspaceMember[];
		loading?: boolean;
		currentRole?: WorkspaceRole;
		onChangeRole?: (userId: string, role: WorkspaceRole) => void;
		onRemove?: (userId: string) => void;
		changingId?: string | null;
		removingId?: string | null;
	}

	let {
		members,
		loading = false,
		currentRole = 'viewer',
		onChangeRole,
		onRemove,
		changingId = null,
		removingId = null,
	}: Props = $props();

	const canManage = $derived(currentRole === 'owner' || currentRole === 'admin');

	const roles: WorkspaceRole[] = ['viewer', 'editor', 'admin'];

	function canChangeRole(member: WorkspaceMember): boolean {
		if (!canManage) return false;
		if (member.role === 'owner') return false;
		if (currentRole === 'admin' && member.role === 'admin') return false;
		return true;
	}

	function canRemoveMember(member: WorkspaceMember): boolean {
		if (member.user_id === auth.user?.id) return false;
		if (member.role === 'owner') return false;
		return canManage;
	}

	function initials(userId: string): string {
		return userId.slice(0, 2).toUpperCase();
	}
</script>

<div class="member-list" role="list" aria-label="Workspace members">
	{#if loading}
		{#each Array(4) as _, i (i)}
			<div class="member-item-sk" role="listitem">
				<Skeleton width="36px" height="36px" radius="50%" />
				<div class="member-sk-col">
					<Skeleton width="55%" height="13px" />
					<Skeleton width="35%" height="10px" />
				</div>
				<Skeleton width="56px" height="20px" radius="999px" />
			</div>
		{/each}

	{:else if members.length === 0}
		<div class="member-empty">No members found.</div>

	{:else}
		{#each members as member (member.user_id)}
			<div class="member-item" role="listitem">
				<!-- Avatar -->
				<div class="member-avatar" aria-hidden="true">
					{initials(member.user_id)}
				</div>

				<!-- Info -->
				<div class="member-info">
					<span class="member-uid">{member.user_id}</span>
					<span class="member-joined">Joined {formatRelativeTime(member.joined_at)}</span>
				</div>

				<!-- Role -->
				<div class="member-role-wrap">
					{#if canChangeRole(member) && onChangeRole}
						<select
							class="member-role-select"
							value={member.role}
							disabled={changingId === member.user_id}
							onchange={(e) => onChangeRole?.(member.user_id, (e.currentTarget as HTMLSelectElement).value as WorkspaceRole)}
							aria-label="Change role for {member.user_id}"
						>
							{#each roles as r (r)}
								<option value={r}>{r}</option>
							{/each}
						</select>
					{:else}
						<RoleBadge role={member.role} />
					{/if}

					{#if member.user_id === auth.user?.id}
						<span class="member-you-badge">you</span>
					{/if}
				</div>

				<!-- Remove -->
				{#if canRemoveMember(member) && onRemove}
					<button
						class="member-remove-btn"
						onclick={() => onRemove?.(member.user_id)}
						disabled={removingId === member.user_id}
						title="Remove member"
						aria-label="Remove {member.user_id}"
					>
						{#if removingId === member.user_id}
							<span class="member-spinner" aria-hidden="true"></span>
						{:else}
							<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
								fill="none" stroke="currentColor" stroke-width="2.5"
								stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<line x1="18" y1="6" x2="6" y2="18"/>
								<line x1="6" y1="6" x2="18" y2="18"/>
							</svg>
						{/if}
					</button>
				{/if}
			</div>
		{/each}
	{/if}
</div>

<style>
	.member-list {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		background: var(--surface);
	}

	.member-item {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 16px;
		border-bottom: 1px solid var(--border);
		transition: background 80ms;
	}

	.member-item:last-child { border-bottom: none; }
	.member-item:hover { background: var(--surface-subtle); }

	.member-item-sk {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 16px;
		border-bottom: 1px solid var(--border);
	}

	.member-avatar {
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: var(--brand-subtle);
		color: var(--brand);
		border: 1px solid color-mix(in srgb, var(--brand) 25%, transparent);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.75rem;
		font-weight: 700;
		flex-shrink: 0;
		font-family: var(--font-mono);
	}

	.member-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.member-uid {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--text-primary);
		font-family: var(--font-mono);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.member-joined {
		font-size: 0.6875rem;
		color: var(--text-muted);
	}

	.member-role-wrap {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}

	.member-role-select {
		font-size: 0.6875rem;
		font-weight: 500;
		padding: 3px 8px;
		background: var(--surface-subtle);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		color: var(--text-secondary);
		cursor: pointer;
		outline: none;
		transition: border-color 80ms;
	}
	.member-role-select:focus { border-color: var(--brand); }
	.member-role-select:disabled { opacity: 0.5; cursor: not-allowed; }

	.member-you-badge {
		font-size: 0.5625rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		padding: 1px 5px;
		background: var(--surface-subtle);
		color: var(--text-muted);
		border: 1px solid var(--border);
		border-radius: var(--radius-xs);
	}

	.member-remove-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		background: none;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text-muted);
		flex-shrink: 0;
		opacity: 0;
		transition: opacity 80ms, color 80ms, background 80ms, border-color 80ms;
	}

	.member-item:hover .member-remove-btn { opacity: 1; }
	.member-remove-btn:hover { color: var(--error); background: var(--error-subtle); border-color: color-mix(in srgb, var(--error) 25%, transparent); }
	.member-remove-btn:disabled { opacity: 0.4; cursor: not-allowed; }

	.member-spinner {
		width: 12px;
		height: 12px;
		border: 1.5px solid var(--text-muted);
		border-top-color: transparent;
		border-radius: 50%;
		animation: spin 0.6s linear infinite;
	}

	.member-sk-col {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 5px;
	}

	.member-empty {
		padding: 20px 16px;
		font-size: 0.8125rem;
		color: var(--text-muted);
		text-align: center;
	}

	@keyframes spin { to { transform: rotate(360deg); } }
</style>
