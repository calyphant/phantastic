<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import ConfirmModal from '$lib/components/ConfirmModal.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage, getErrorAction } from '$lib/api/errors';
  import * as teams from '$lib/api/teams';
  import type { WorkspaceMember, WorkspaceRole } from '$lib/api/types';

  let { data }: PageProps = $props();
  let memberOverrides = $state<WorkspaceMember[] | null>(null);
  const members = $derived(memberOverrides ?? data.members);
  let inviteEmail = $state('');
  let inviteRole = $state<WorkspaceRole>('editor');
  let inviting = $state(false);
  let showInvite = $state(false);
  let removeTarget = $state<string | null>(null);
  let removing = $state(false);

  const currentUserId = $derived(authState.user?.id ?? '');
  const currentMember = $derived(members.find((m: WorkspaceMember) => m.user_id === currentUserId));
  const isAdmin = $derived(currentMember?.role === 'owner' || currentMember?.role === 'admin');

  async function sendInvite() {
    if (!inviteEmail.trim() || !authState.accessToken) return;
    inviting = true;
    const result = await teams.inviteMember(data.workspace.id, { email: inviteEmail.trim(), role: inviteRole }, { token: authState.accessToken });
    inviting = false;
    if (!result.ok) {
      const action = getErrorAction(result.error);
      if (action === 'forbidden') {
        pushToast({ level: 'error', title: 'You cannot invite members with a role equal to or above yours.' });
      } else if (action === 'upgrade') {
        pushToast({ level: 'warning', title: 'Plan upgrade required to invite more members.' });
      } else {
        pushToast({ level: 'error', title: toUserMessage(result.error) });
      }
      return;
    }
    pushToast({ level: 'success', title: `Invite sent to ${inviteEmail}` });
    inviteEmail = ''; showInvite = false;
  }

  async function removeMember() {
    if (!removeTarget || !authState.accessToken) return;
    removing = true;
    const result = await teams.removeMember(data.workspace.id, removeTarget, { token: authState.accessToken });
    removing = false;
    if (!result.ok) { pushToast({ level: 'error', title: toUserMessage(result.error) }); removeTarget = null; return; }
    memberOverrides = members.filter((m: WorkspaceMember) => m.user_id !== removeTarget);
    pushToast({ level: 'info', title: 'Member removed' });
    removeTarget = null;
  }
</script>

<svelte:head><title>Members — {data.workspace.name} — Calyphant</title></svelte:head>

<div style="max-width: 720px;">
  <div class="ws-page-header" style="display:flex;justify-content:space-between;align-items:flex-start;">
    <div>
      <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">Members</h1>
      <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0;">{members.length} member{members.length !== 1 ? 's' : ''}</p>
    </div>
    {#if isAdmin && !showInvite}
      <Button variant="primary" size="sm" onclick={() => showInvite = true}>Invite</Button>
    {/if}
  </div>

  {#if showInvite}
    <div style="background:var(--surface);border:1px solid var(--accent);border-radius:12px;padding:20px;margin-bottom:20px;">
      <form onsubmit={(e) => { e.preventDefault(); sendInvite(); }} style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;">
        <div style="flex:1;min-width:200px;">
          <label for="inv-email" style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-secondary);margin-bottom:4px;">Email</label>
          <input id="inv-email" type="email" bind:value={inviteEmail} placeholder="colleague@co.com" required style="width:100%;padding:8px 12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);outline:none;" />
        </div>
        <div style="width:120px;">
          <label for="inv-role" style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-secondary);margin-bottom:4px;">Role</label>
          <select id="inv-role" bind:value={inviteRole} style="width:100%;padding:8px 12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);">
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div style="display:flex;gap:8px;">
          <Button variant="ghost" size="sm" onclick={() => showInvite = false}>Cancel</Button>
          <Button variant="primary" size="sm" type="submit" loading={inviting}>Send</Button>
        </div>
      </form>
    </div>
  {/if}

  <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
    {#each members as member, i (member.user_id)}
      <div style="display:flex;align-items:center;gap:12px;padding:12px 16px;{i > 0 ? 'border-top:1px solid var(--border);' : ''}">
        <span style="width:32px;height:32px;border-radius:50%;background:var(--accent);color:white;display:flex;align-items:center;justify-content:center;font-size:0.6875rem;font-weight:700;flex-shrink:0;">{member.user_id.slice(0,2).toUpperCase()}</span>
        <div style="flex:1;min-width:0;">
          <span style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);">{member.user_id}{#if member.user_id === currentUserId}<span style="font-size:0.5625rem;margin-left:6px;padding:1px 5px;border-radius:999px;background:rgba(99,102,241,0.15);color:var(--accent);font-weight:700;text-transform:uppercase;">You</span>{/if}</span>
          <span style="display:block;font-size:0.6875rem;color:var(--text-muted);">Joined {new Date(member.joined_at).toLocaleDateString()}</span>
        </div>
        <span style="font-size:0.6875rem;text-transform:capitalize;padding:2px 8px;border-radius:999px;font-weight:600;background:rgba(255,255,255,0.06);color:var(--text-muted);">{member.role}</span>
        {#if isAdmin && member.user_id !== currentUserId}
          <Button variant="ghost" size="sm" onclick={() => removeTarget = member.user_id}>Remove</Button>
        {/if}
      </div>
    {/each}
  </div>
</div>

<ConfirmModal open={removeTarget !== null} title="Remove member?" description="They will lose access immediately." confirmLabel="Remove" loading={removing} onconfirm={removeMember} oncancel={() => removeTarget = null} />
