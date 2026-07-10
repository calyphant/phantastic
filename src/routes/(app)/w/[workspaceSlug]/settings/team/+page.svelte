<!-- src/routes/(app)/w/[workspaceSlug]/settings/team/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { TeamsWorkspaceMember, TeamsWorkspaceRole } from "$lib/api/types";
  import { workspaceSettingsHref, workspaceSettingsNav } from "$lib/config/workspace-settings-nav";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const workspace = $derived($page.data?.workspace);
  const currentUser = $derived($page.data?.user);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const currentPath = $derived($page.url.pathname);

  const settingsLinks = $derived(
    workspaceSettingsNav.map((item) => ({
      href: workspaceSettingsHref(slug, item.segment),
      label: item.label,
    }))
  );

  let members = $state<TeamsWorkspaceMember[]>([]);
  let loading = $state(true);
  let inviteEmail = $state("");
  let inviteRole = $state<TeamsWorkspaceRole>("editor");
  let inviting = $state(false);
  let inviteError = $state("");
  let showInviteForm = $state(false);

  // Updating a member's role
  let updatingRole = $state<string | null>(null);

  // Removing a member
  let confirmRemove = $state<string | null>(null);
  let removing = $state<string | null>(null);

  const myRole = $derived(workspace?.role ?? "viewer");
  const isAdminOrOwner = $derived(["owner", "admin"].includes(myRole));
  const tierName = $derived(workspace?.billing_tier ?? "explorer");
  const isTeamTier = $derived(["team", "mega_team", "enterprise"].includes(tierName));

  const roleOrder: TeamsWorkspaceRole[] = ["viewer", "editor", "admin", "owner"];

  function canManage(targetRole: TeamsWorkspaceRole) {
    return roleOrder.indexOf(myRole as TeamsWorkspaceRole) > roleOrder.indexOf(targetRole);
  }

  async function load() {
    loading = true;
    try {
      const result = await api.iam.teams.listWorkspaceMembers(workspace?.id);
      if (result.ok) {
        members = result.data.members ?? [];
      } else {
        toast.error("Couldn't load members", result.error.error ?? "Please try again.");
      }
    } catch {
      toast.error("Couldn't load members");
    } finally {
      loading = false;
    }
  }

  async function invite() {
    inviteError = "";
    if (!inviteEmail.trim()) {
      inviteError = "Enter an email address.";
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) {
      inviteError = "That doesn't look like a valid email.";
      return;
    }

    inviting = true;
    try {
      const result = await api.iam.teams.inviteWorkspaceMember(workspace?.id, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      if (result.ok) {
        toast.success("Invite sent!", `${inviteEmail.trim()} will get an email shortly.`);
        inviteEmail = "";
        inviteRole = "editor";
        showInviteForm = false;
        await load();
      } else {
        const cls = api.iam.teams.classifyInviteWorkspaceMemberFailure(result);
        inviteError = inviteFailureMessage(cls);
      }
    } catch {
      inviteError = "Network error. Check your connection.";
    } finally {
      inviting = false;
    }
  }

  function inviteFailureMessage(cls: string): string {
    const messages: Record<string, string> = {
      admin_role_required: "Only admins and owners can invite members.",
      invite_role_hierarchy_violation:
        "You can't invite someone with a role equal to or higher than yours.",
      workspace_member_limit_reached: "This workspace has reached its member limit.",
      invite_rate_limited: "Too many invites sent recently. Try again shortly.",
      invite_rate_limit_unavailable: "Invites are temporarily unavailable. Try again shortly.",
    };
    return messages[cls] ?? "Couldn't send the invite. Try again.";
  }

  async function changeRole(userId: string, newRole: TeamsWorkspaceRole) {
    updatingRole = userId;
    try {
      const result = await api.iam.teams.updateWorkspaceMemberRole(workspace?.id, userId, {
        role: newRole,
      });
      if (result.ok) {
        members = members.map((m) => (m.user_id === userId ? { ...m, role: newRole } : m));
        toast.success("Role updated");
      } else {
        const cls = api.iam.teams.classifyUpdateWorkspaceMemberRoleFailure(result);
        toast.error("Couldn't update role", roleChangeFailureMessage(cls));
      }
    } catch {
      toast.error("Network error");
    } finally {
      updatingRole = null;
    }
  }

  function roleChangeFailureMessage(cls: string): string {
    const messages: Record<string, string> = {
      admin_role_required: "Only admins and owners can change roles.",
      target_role_not_manageable: "You can't manage a member with an equal or higher role.",
      assigned_role_not_allowed: "You can't assign a role equal to or higher than your own.",
      member_not_found: "That member no longer exists.",
    };
    return messages[cls] ?? "Please try again.";
  }

  async function removeMember(userId: string) {
    removing = userId;
    try {
      const result = await api.iam.teams.removeWorkspaceMember(workspace?.id, userId);
      if (result.ok) {
        members = members.filter((m) => m.user_id !== userId);
        confirmRemove = null;
        toast.success("Member removed");
      } else {
        const cls = api.iam.teams.classifyRemoveWorkspaceMemberFailure(result);
        toast.error("Couldn't remove member", removeFailureMessage(cls));
      }
    } catch {
      toast.error("Network error");
    } finally {
      removing = null;
    }
  }

  function removeFailureMessage(cls: string): string {
    const messages: Record<string, string> = {
      admin_role_required: "Only admins and owners can remove members.",
      target_role_not_removable: "You can't remove a member with an equal or higher role.",
      member_not_found: "That member no longer exists.",
    };
    return messages[cls] ?? "Please try again.";
  }

  function roleColor(role: string) {
    return (
      { owner: "warning", admin: "brand", editor: "success", viewer: "neutral" }[role] ?? "neutral"
    );
  }

  function relTime(iso: string) {
    const diff = Date.now() - new Date(iso).getTime();
    const days = Math.floor(diff / 86400000);
    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days < 30) return `${days}d ago`;
    return new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric" });
  }

  const availableRoles: { value: TeamsWorkspaceRole; label: string; desc: string }[] = [
    { value: "viewer", label: "Viewer", desc: "Read-only access" },
    { value: "editor", label: "Editor", desc: "Edit data and run queries" },
    { value: "admin", label: "Admin", desc: "Full access except billing and workspace deletion" },
  ];

  onMount(load);
</script>

<svelte:head>
  <title>Team — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="team-page">
  <div class="page-header">
    <div>
      <h1 class="page-title">Team</h1>
      <p class="page-desc">Manage who has access to this workspace and what they can do.</p>
    </div>
    {#if isAdminOrOwner}
      <div class="header-actions">
        {#if !isTeamTier}
          <div class="tier-lock-notice">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <rect
                x="1.5"
                y="5.5"
                width="10"
                height="7"
                rx="1.5"
                stroke="currentColor"
                stroke-width="1.2"
              />
              <path
                d="M3.5 5.5V4a3 3 0 0 1 6 0v1.5"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
              />
            </svg>
            Team+ needed to invite members
          </div>
        {:else if !showInviteForm}
          <button class="btn-invite" onclick={() => (showInviteForm = true)}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M7 2v10M2 7h10"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              />
            </svg>
            Invite member
          </button>
        {/if}
      </div>
    {/if}
  </div>

  <nav class="settings-tabs" aria-label="Workspace settings sections">
    {#each settingsLinks as item (item.href)}
      <a
        href={item.href}
        class="settings-tab {currentPath === item.href || currentPath.startsWith(item.href + '/')
          ? 'settings-tab--active'
          : ''}"
      >
        {item.label}
      </a>
    {/each}
  </nav>

  <!-- Invite form -->
  {#if showInviteForm && isTeamTier}
    <div class="invite-card">
      <div class="invite-card__head">
        <h2 class="invite-card__title">Send an invite</h2>
        <button
          class="invite-close"
          onclick={() => {
            showInviteForm = false;
            inviteEmail = "";
            inviteError = "";
          }}
          aria-label="Close"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M2 2l10 10M12 2L2 12"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>

      <div class="invite-card__body">
        <div class="invite-fields">
          <div class="field">
            <label for="invite-email" class="field-label">Email address</label>
            <input
              id="invite-email"
              type="email"
              bind:value={inviteEmail}
              class="field-input {inviteError ? 'field-input--error' : ''}"
              placeholder="teammate@company.com"
              onkeydown={(e) => e.key === "Enter" && invite()}
            />
            {#if inviteError}<p class="field-error">{inviteError}</p>{/if}
          </div>

          <div class="field">
            <label for="invite-role" class="field-label">Role</label>
            <select id="invite-role" bind:value={inviteRole} class="field-select">
              {#each availableRoles as r (r.value)}
                <option value={r.value}>{r.label} — {r.desc}</option>
              {/each}
            </select>
          </div>
        </div>

        <div class="role-info-grid">
          {#each availableRoles as r (r.value)}
            <div class="role-info-card" class:role-info-card--active={inviteRole === r.value}>
              <button
                type="button"
                class="role-info-card__inner"
                onclick={() => (inviteRole = r.value)}
              >
                <span
                  class="role-chip role-chip--{r.value === 'viewer'
                    ? 'neutral'
                    : r.value === 'editor'
                      ? 'success'
                      : 'brand'}">{r.label}</span
                >
                <p class="role-info-desc">
                  {#if r.value === "viewer"}
                    Can see tables, queries, and schema — but can't change anything.
                  {:else if r.value === "editor"}
                    Can edit data, run queries, and make schema changes. Can't manage members.
                  {:else}
                    Full access to everything except billing and deleting the workspace.
                  {/if}
                </p>
              </button>
            </div>
          {/each}
        </div>
      </div>

      <div class="invite-card__footer">
        <button
          class="btn-cancel-sm"
          onclick={() => {
            showInviteForm = false;
            inviteEmail = "";
            inviteError = "";
          }}>Cancel</button
        >
        <button class="btn-invite-send" onclick={invite} disabled={inviting}>
          {#if inviting}<span class="spinner-sm"></span>{/if}
          {inviting ? "Sending…" : "Send invite"}
        </button>
      </div>
    </div>
  {/if}

  <!-- Members list -->
  <div class="members-card">
    {#if loading}
      <div class="members-loading">
        {#each { length: 4 } as _, i (i)}
          <div class="member-row-skeleton">
            <div class="skeleton" style="width: 36px; height: 36px; border-radius: 50%;"></div>
            <div style="flex:1; display:flex; flex-direction:column; gap:5px;">
              <div
                class="skeleton"
                style="width: {50 + i * 10}%; height: 12px; border-radius: 4px;"
              ></div>
              <div class="skeleton" style="width: 30%; height: 10px; border-radius: 4px;"></div>
            </div>
          </div>
        {/each}
      </div>
    {:else if members.length === 0}
      <div class="members-empty">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
          <circle cx="12" cy="10" r="4" stroke="var(--border-strong)" stroke-width="1.5" />
          <path
            d="M4 26a8 8 0 0 1 16 0"
            stroke="var(--border-strong)"
            stroke-width="1.5"
            stroke-linecap="round"
          />
          <path
            d="M22 13v6M25 16h-6"
            stroke="var(--border-strong)"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
        <p>No members yet. Invite your teammates to get started.</p>
      </div>
    {:else}
      <div class="members-list">
        {#each members as member (member.user_id)}
          <div class="member-row">
            <div
              class="member-avatar"
              style="background: hsl({Math.abs(
                (member.name || member.user_id).charCodeAt(0) * 137
              ) % 360}, 55%, 50%)"
            >
              {(member.name || member.user_id)[0].toUpperCase()}
            </div>

            <div class="member-info">
              <p class="member-name">{member.name || member.user_id}</p>
              <p class="member-meta">
                <span>{member.user_id}</span>
                <span class="dot">·</span>
                <span>Joined {relTime(member.joined_at)}</span>
                {#if member.user_id === currentUser?.id}
                  <span class="dot">·</span>
                  <span class="you-badge">you</span>
                {/if}
              </p>
            </div>

            <div class="member-role-area">
              {#if isAdminOrOwner && canManage(member.role) && member.user_id !== currentUser?.id}
                <div class="role-select-wrap" class:loading={updatingRole === member.user_id}>
                  <select
                    class="role-select"
                    value={member.role}
                    disabled={updatingRole === member.user_id}
                    onchange={(e) =>
                      changeRole(
                        member.user_id,
                        (e.target as HTMLSelectElement).value as TeamsWorkspaceRole
                      )}
                  >
                    {#each availableRoles as r (r.value)}
                      <option value={r.value}>{r.label}</option>
                    {/each}
                  </select>
                  {#if updatingRole === member.user_id}
                    <span class="spinner-xs"></span>
                  {/if}
                </div>
              {:else}
                <span class="role-badge role-badge--{roleColor(member.role)}">{member.role}</span>
              {/if}
            </div>

            {#if isAdminOrOwner && canManage(member.role) && member.user_id !== currentUser?.id}
              <div class="member-actions">
                {#if confirmRemove === member.user_id}
                  <div class="remove-confirm">
                    <span>Remove?</span>
                    <button
                      class="confirm-yes"
                      onclick={() => removeMember(member.user_id)}
                      disabled={removing === member.user_id}
                    >
                      {removing === member.user_id ? "…" : "Yes"}
                    </button>
                    <button class="confirm-no" onclick={() => (confirmRemove = null)}>No</button>
                  </div>
                {:else}
                  <button
                    class="remove-btn"
                    onclick={() => (confirmRemove = member.user_id)}
                    title="Remove member"
                    aria-label="Remove member"
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                      <path
                        d="M2 2l9 9M11 2L2 11"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                      />
                    </svg>
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Info callout about roles -->
  <div class="roles-info">
    <div class="roles-info__icon">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <circle cx="7" cy="7" r="5.5" stroke="var(--info)" stroke-width="1.2" />
        <path d="M7 6.5v3.5M7 5V5" stroke="var(--info)" stroke-width="1.4" stroke-linecap="round" />
      </svg>
    </div>
    <p>
      <strong>How roles work:</strong> Viewers read everything. Editors can change data and run queries.
      Admins manage the workspace. Only the owner can delete the workspace or transfer ownership.
    </p>
  </div>
</div>

<style>
  .team-page {
    max-width: 760px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: 1.5rem;
    border-bottom: 1px solid var(--border);
    flex-wrap: wrap;
  }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }

  .page-desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-shrink: 0;
  }

  .tier-lock-notice {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 0.4375rem 0.875rem;
    border-radius: var(--radius-md);
  }

  .btn-invite {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 1rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background var(--duration-fast);
    white-space: nowrap;
  }
  .btn-invite:hover {
    background: var(--brand-hover);
  }

  /* Settings nav */
  .settings-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding-bottom: 0.25rem;
    margin-top: -0.25rem;
    border-bottom: 1px solid var(--border);
  }

  .settings-tab {
    display: inline-flex;
    align-items: center;
    border: 1px solid transparent;
    border-radius: 999px;
    padding: 0.4rem 0.7rem;
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    transition:
      color var(--duration-fast),
      border-color var(--duration-fast),
      background var(--duration-fast);
  }

  .settings-tab:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .settings-tab--active {
    color: var(--brand);
    border-color: color-mix(in srgb, var(--brand) 30%, transparent);
    background: color-mix(in srgb, var(--brand) 10%, var(--surface));
  }

  /* Invite form */
  .invite-card {
    border: 1px solid var(--brand-border);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
    border-radius: var(--radius-lg);
    overflow: hidden;
    animation: fade-in-up var(--duration-base) var(--ease-out) both;
  }

  .invite-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .invite-card__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .invite-close {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    padding: 4px;
    border-radius: var(--radius-sm);
    display: flex;
    transition:
      color var(--duration-fast),
      background var(--duration-fast);
  }
  .invite-close:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .invite-card__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .invite-fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  .role-info-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.625rem;
  }

  .role-info-card {
    border: 1.5px solid var(--border);
    border-radius: var(--radius-md);
    transition:
      border-color var(--duration-fast),
      background var(--duration-fast);
  }

  .role-info-card--active {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }

  .role-info-card__inner {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 0.75rem;
    text-align: left;
    width: 100%;
    background: none;
    border: none;
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .role-info-desc {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.45;
  }

  .invite-card__footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 1rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .btn-invite-send {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1.125rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background var(--duration-fast);
  }
  .btn-invite-send:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-invite-send:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  /* Members list */
  .members-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .members-loading {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .member-row-skeleton {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .member-row-skeleton:last-child {
    border-bottom: none;
  }

  .skeleton {
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  .members-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 3.5rem 2rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  .members-list {
    display: flex;
    flex-direction: column;
  }

  .member-row {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 0.875rem 1.25rem;
    border-bottom: 1px solid var(--border);
    transition: background var(--duration-fast);
  }

  .member-row:last-child {
    border-bottom: none;
  }
  .member-row:hover {
    background: var(--surface-subtle);
  }

  .member-avatar {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.8125rem;
    font-weight: 700;
    color: #fff;
    flex-shrink: 0;
  }

  .member-info {
    flex: 1;
    min-width: 0;
  }

  .member-name {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-primary);
    margin: 0 0 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .member-name.mono {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }

  .member-meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .dot {
    opacity: 0.4;
  }

  .you-badge {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    padding: 0px 5px;
    border-radius: 999px;
  }

  .member-role-area {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  .role-select-wrap {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .role-select {
    padding: 0.3125rem 0.625rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
    font-family: var(--font-sans);
    appearance: auto;
    transition: border-color var(--duration-fast);
  }
  .role-select:focus {
    border-color: var(--brand);
  }
  .role-select:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .role-badge {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: capitalize;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid;
  }

  .role-badge--warning {
    background: var(--warning-subtle);
    color: var(--warning);
    border-color: var(--warning-border);
  }
  .role-badge--brand {
    background: var(--brand-subtle);
    color: var(--brand);
    border-color: var(--brand-border);
  }
  .role-badge--success {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }
  .role-badge--neutral {
    background: var(--surface-subtle);
    color: var(--text-muted);
    border-color: var(--border);
  }

  .role-chip {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: capitalize;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid;
    width: fit-content;
  }
  .role-chip--brand {
    background: var(--brand-subtle);
    color: var(--brand);
    border-color: var(--brand-border);
  }
  .role-chip--success {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }
  .role-chip--neutral {
    background: var(--surface-subtle);
    color: var(--text-muted);
    border-color: var(--border);
  }

  .member-actions {
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }

  .remove-btn {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    padding: 5px;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    opacity: 0;
    transition:
      background var(--duration-fast),
      color var(--duration-fast),
      opacity var(--duration-fast);
  }

  .member-row:hover .remove-btn {
    opacity: 1;
  }
  .remove-btn:hover {
    background: var(--error-subtle);
    color: var(--error);
  }

  .remove-confirm {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .confirm-yes {
    padding: 2px 8px;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .confirm-no {
    padding: 2px 8px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  /* Info callout */
  .roles-info {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--info-subtle);
    border: 1px solid var(--info-border);
    border-radius: var(--radius-md);
  }

  .roles-info__icon {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .roles-info p {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .roles-info strong {
    color: var(--text-primary);
  }

  /* Shared form styles */
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field-label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field-input {
    padding: 0.5rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    width: 100%;
    box-sizing: border-box;
    transition:
      border-color var(--duration-fast),
      box-shadow var(--duration-fast);
  }
  .field-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .field-input--error {
    border-color: var(--error);
  }

  .field-select {
    padding: 0.5rem 0.75rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color var(--duration-fast);
    width: 100%;
  }
  .field-select:focus {
    border-color: var(--brand);
  }

  .field-error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }

  .btn-cancel-sm {
    padding: 0.5rem 0.875rem;
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition:
      border-color var(--duration-fast),
      color var(--duration-fast);
  }
  .btn-cancel-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .spinner-sm {
    width: 13px;
    height: 13px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  .spinner-xs {
    width: 11px;
    height: 11px;
    border: 2px solid var(--border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 640px) {
    .invite-fields {
      grid-template-columns: 1fr;
    }
    .role-info-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
