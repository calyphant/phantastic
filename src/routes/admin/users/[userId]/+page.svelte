<!-- src/routes/admin/users/[userId]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type { AdminTier, AdminUser } from "#lib/api/index.ts";

  const api = createCalyphantApi({});
  const userId = $derived(
    (page.params as Record<string, string | undefined>).userId ?? ""
  );

  // ── State ──────────────────────────────────────────────────────────────────
  let user = $state<AdminUser | null>(null);
  let loading = $state(true);
  let error = $state<string | null>(null);

  // Ban / unban
  let banPending = $state(false);
  let banSuccess = $state(false);
  let banError = $state("");
  let showBanConfirm = $state(false);

  // Force verify
  let verifyPending = $state(false);
  let verifySuccess = $state(false);
  let verifyError = $state("");

  // ── Load ───────────────────────────────────────────────────────────────────
  async function loadUser() {
    loading = true;
    error = null;
    const res = await api.platform.admin.getUser(userId);
    if (res.ok) {
      user = res.data;
    } else {
      error = res.error.error;
    }
    loading = false;
  }

  onMount(() => {
    if (!userId) {
      void goto("/admin/users");
      return;
    }
    loadUser();
  });

  // ── Actions ────────────────────────────────────────────────────────────────
  async function toggleBan() {
    if (!user) return;
    showBanConfirm = false;
    banPending = true;
    banError = "";
    banSuccess = false;

    const newBan = user.is_active; // if active → ban (true), if banned → unban (false)
    const res = await api.platform.admin.toggleUserBan(userId, { ban: newBan });
    if (res.ok) {
      user = { ...user, is_active: !newBan };
      banSuccess = true;
      setTimeout(() => (banSuccess = false), 3000);
    } else {
      banError = res.error.error;
    }
    banPending = false;
  }

  async function forceVerify() {
    if (!user || user.is_verified) return;
    verifyPending = true;
    verifyError = "";
    verifySuccess = false;

    const res = await api.platform.admin.verifyUser(userId);
    if (res.ok && res.data.verified) {
      user = { ...user, is_verified: true };
      verifySuccess = true;
      setTimeout(() => (verifySuccess = false), 3000);
    } else if (!res.ok) {
      verifyError = res.error.error;
    }
    verifyPending = false;
  }

  // ── Helpers ────────────────────────────────────────────────────────────────
  function tierLabel(t: AdminTier): string {
    return { explorer: "Explorer", team: "Team", business: "Business", enterprise: "Enterprise" }[t];
  }

  function tierBgClass(t: AdminTier): string {
    return `tier-pill--${t}`;
  }

  function relDate(iso: string): string {
    const d = new Date(iso);
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }
</script>

<svelte:head>
  <title>{user ? user.email : "User"} — Admin Users</title>
</svelte:head>

<div class="page">
  <!-- ── Breadcrumb / header ── -->
  <div class="page-header">
    <div class="breadcrumb">
      <a href="/admin/users" class="breadcrumb__link">Users</a>
      <span class="breadcrumb__sep">/</span>
      <span class="breadcrumb__current">{user?.email ?? userId}</span>
    </div>
  </div>

  {#if loading}
    <div class="loading-state">
      <div class="spinner"></div>
      <p>Loading user details...</p>
    </div>
  {:else if error}
    <div class="error-page">
      <div class="error-icon">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
          <circle cx="16" cy="16" r="14" stroke="currentColor" stroke-width="1.5"/>
          <path d="M11 11l10 10M21 11l-10 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </div>
      <p class="error-page__msg">{error}</p>
      <button type="button" class="btn btn-secondary btn-sm" onclick={loadUser}>Try again</button>
    </div>
  {:else if user}
    <!-- ── Profile card ── -->
    <div class="profile-card">
      <div class="profile-card__avatar" class:avatar--superadmin={user.is_superadmin}>
        {user.email[0].toUpperCase()}
        {#if user.is_superadmin}
          <span class="avatar__superadmin-crown" title="Superadmin">
            <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
              <path d="M1 8h8L8 4 5 6.5 5 2 2 6.5 2 4z"/>
            </svg>
          </span>
        {/if}
      </div>

      <div class="profile-card__info">
        <div class="profile-card__name-row">
          <h1 class="profile-card__name">{user.full_name ?? "(No name)"}</h1>
          {#if !user.is_active}
            <span class="status-pill status-pill-error">Banned</span>
          {:else if !user.is_verified}
            <span class="status-pill status-pill-sleeping">Unverified</span>
          {:else}
            <span class="status-pill status-pill-online">Active</span>
          {/if}
        </div>
        <p class="profile-card__email">{user.email}</p>
        <div class="profile-card__meta">
          <span class="meta-item">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="6" r="5" stroke="currentColor" stroke-width="1.1"/><path d="M6 3.5v3l2 1.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>
            Joined {relDate(user.created_at)}
          </span>
          <span class="meta-item">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M1 10.5V9a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.5M6 5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" stroke="currentColor" stroke-width="1.1"/></svg>
            ID: <code class="meta-id">{user.id}</code>
          </span>
          {#if user.is_superadmin}
            <span class="meta-item meta-item--danger">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M1 10h10L6 2z"/></svg>
              Superadmin — handle with care
            </span>
          {/if}
        </div>
      </div>
    </div>

    <!-- ── Two-col layout ── -->
    <div class="content-grid">
      <!-- Left: actions ── -->
      <div class="actions-col">
        <!-- Workspaces ── -->
        <div class="action-card">
          <div class="action-card__header">
            <div class="action-card__icon action-card__icon--tier">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M8 1.5L14 5.5v5L8 14.5 2 10.5v-5L8 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
                <path d="M8 1.5v13M2 5.5l6 3 6-3" stroke="currentColor" stroke-width="1.2"/>
              </svg>
            </div>
            <div>
              <h2 class="action-card__title">Workspaces</h2>
              <p class="action-card__desc">
                A plan belongs to a workspace, not to a person. Each membership shows the workspace's plan.
              </p>
            </div>
          </div>

          {#if user.workspace_memberships.length === 0}
            <p class="action-card__desc">This user belongs to no workspaces.</p>
          {:else}
            <ul class="membership-list">
              {#each user.workspace_memberships as m (m.workspace_id)}
                <li class="membership-row">
                  <span class="membership-row__name">{m.name}</span>
                  <span class="membership-row__role">{m.role}</span>
                  <span class="tier-pill {tierBgClass(m.billing_tier)}">{tierLabel(m.billing_tier)}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>

        <!-- Ban / unban ── -->
        <div class="action-card action-card--danger">
          <div class="action-card__header">
            <div class="action-card__icon action-card__icon--ban">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.2"/>
                <path d="M3.5 3.5l9 9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
            </div>
            <div>
              <h2 class="action-card__title">{user.is_active ? "Ban Account" : "Unban Account"}</h2>
              <p class="action-card__desc">
                {user.is_active
                  ? "This blocks the user from logging in. Reversible."
                  : "This restores login access for the user."}
              </p>
            </div>
          </div>

          {#if user.is_superadmin}
            <div class="guard-notice guard-notice--warn">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M7 1.5L13 12.5H1L7 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
                <path d="M7 5.5v3M7 10v.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
              Cannot ban a superadmin. Remove superadmin status first.
            </div>
          {:else}
            {#if showBanConfirm}
              <div class="confirm-box">
                <p class="confirm-box__text">
                  {user.is_active
                    ? `You're about to ban ${user.email}. They won't be able to log in.`
                    : `You're about to unban ${user.email}. They'll regain access.`}
                  Confirm?
                </p>
                <div class="confirm-box__actions">
                  <button
                    type="button"
                    class="btn btn-sm {user.is_active ? 'btn-danger' : 'btn-primary'}"
                    onclick={toggleBan}
                    disabled={banPending}
                  >
                    {banPending ? "Working..." : user.is_active ? "Yes, Ban" : "Yes, Unban"}
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" onclick={() => (showBanConfirm = false)}>
                    Cancel
                  </button>
                </div>
              </div>
            {/if}

            {#if banError}
              <p class="form-error">{banError}</p>
            {/if}

            {#if banSuccess}
              <p class="form-success">{user.is_active ? "Account is now active." : "Account has been banned."}</p>
            {/if}

            {#if !showBanConfirm}
              <div class="action-card__footer">
                <button
                  type="button"
                  class="btn btn-sm {user.is_active ? 'btn-danger' : 'btn-secondary'}"
                  onclick={() => (showBanConfirm = true)}
                  disabled={banPending}
                >
                  {user.is_active ? "Ban this user" : "Unban this user"}
                </button>
              </div>
            {/if}
          {/if}
        </div>

        <!-- Force verify ── -->
        {#if !user.is_verified}
          <div class="action-card">
            <div class="action-card__header">
              <div class="action-card__icon action-card__icon--verify">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.2"/>
                  <path d="M5 8l2.5 2.5L11 5.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
              <div>
                <h2 class="action-card__title">Force Verify</h2>
                <p class="action-card__desc">
                  This user hasn't confirmed their email. You can manually mark them as verified — useful for internal or trusted accounts.
                </p>
              </div>
            </div>

            {#if verifyError}
              <p class="form-error">{verifyError}</p>
            {/if}

            {#if verifySuccess}
              <p class="form-success">Account marked as verified.</p>
            {/if}

            <div class="action-card__footer">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                onclick={forceVerify}
                disabled={verifyPending}
              >
                {verifyPending ? "Working..." : "Mark as Verified"}
              </button>
            </div>
          </div>
        {:else}
          <div class="action-card action-card--muted">
            <div class="action-card__header">
              <div class="action-card__icon action-card__icon--verify">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.2"/>
                  <path d="M5 8l2.5 2.5L11 5.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
              <div>
                <h2 class="action-card__title">Email Verified</h2>
                <p class="action-card__desc">This user has already confirmed their email address.</p>
              </div>
            </div>
          </div>
        {/if}
      </div>

      <!-- Right: details ── -->
      <div class="details-col">
        <!-- Account info ── -->
        <div class="detail-card">
          <h3 class="detail-card__title">Account Details</h3>
          <div class="detail-list">
            <div class="detail-row">
              <span class="detail-row__key">User ID</span>
              <code class="detail-row__val detail-row__val--mono">{user.id}</code>
            </div>
            <div class="detail-row">
              <span class="detail-row__key">Email</span>
              <span class="detail-row__val">{user.email}</span>
            </div>
            <div class="detail-row">
              <span class="detail-row__key">Full Name</span>
              <span class="detail-row__val">{user.full_name ?? "—"}</span>
            </div>
            <div class="detail-row">
              <span class="detail-row__key">Workspaces</span>
              <span class="detail-row__val">{user.workspace_memberships.length}</span>
            </div>
            <div class="detail-row">
              <span class="detail-row__key">Status</span>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                {#if !user.is_active}
                  <span class="status-pill status-pill-error">Banned</span>
                {:else}
                  <span class="status-pill status-pill-online">Active</span>
                {/if}
                {#if user.is_verified}
                  <span class="status-pill status-pill-online">Verified</span>
                {:else}
                  <span class="status-pill status-pill-sleeping">Unverified</span>
                {/if}
                {#if user.is_superadmin}
                  <span class="status-pill status-pill-error">Superadmin</span>
                {/if}
              </div>
            </div>
            <div class="detail-row">
              <span class="detail-row__key">Joined</span>
              <span class="detail-row__val">{relDate(user.created_at)}</span>
            </div>
          </div>
        </div>

        <!-- Preferences snapshot ── -->
        {#if user.preferences && Object.keys(user.preferences).length > 0}
          <div class="detail-card">
            <h3 class="detail-card__title">Saved Preferences</h3>
            <pre class="pref-json">{JSON.stringify(user.preferences, null, 2)}</pre>
          </div>
        {/if}

        <!-- Danger zone ── -->
        <div class="danger-zone">
          <div class="danger-zone__label">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <path d="M6.5 1.5L12 11.5H1L6.5 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
              <path d="M6.5 5v3M6.5 9.5v.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
            </svg>
            Audit note
          </div>
          <p class="danger-zone__text">
            All admin actions on this user are logged in the audit trail.
            Account status changes are recorded for compliance — proceed deliberately.
          </p>
          <a href="/admin/audit?filter_user_id={user.id}" class="danger-zone__link">
            View audit log for this user →
          </a>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .page {
    padding: 2rem;
    max-width: 960px;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* ── Breadcrumb ── */
  .page-header { display: flex; flex-direction: column; gap: 4px; }

  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
  }

  .breadcrumb__link { color: var(--brand); text-decoration: none; }
  .breadcrumb__link:hover { text-decoration: underline; }
  .breadcrumb__sep { color: var(--text-muted); }
  .breadcrumb__current { color: var(--text-muted); }

  /* ── Loading / error ── */
  .loading-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 4rem 1rem;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .error-page {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 4rem 1rem;
    text-align: center;
  }

  .error-icon { color: var(--error); }

  .error-page__msg {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  /* ── Profile card ── */
  .profile-card {
    display: flex;
    align-items: center;
    gap: 1.25rem;
    padding: 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
  }

  .profile-card__avatar {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    background: color-mix(in oklab, var(--brand) 70%, var(--pulse));
    color: #fff;
    font-size: 1.375rem;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    position: relative;
  }

  .avatar--superadmin {
    background: color-mix(in oklab, var(--error) 70%, var(--brand));
  }

  .avatar__superadmin-crown {
    position: absolute;
    bottom: -2px;
    right: -2px;
    width: 18px;
    height: 18px;
    background: var(--warning);
    color: #fff;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .profile-card__info { flex: 1; min-width: 0; }

  .profile-card__name-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 4px;
  }

  .profile-card__name {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    font-family: var(--font-mono);
  }

  .profile-card__email {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0 0 8px;
  }

  .profile-card__meta {
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
  }

  .meta-item {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .meta-item--danger { color: var(--error); }

  .meta-id {
    font-family: var(--font-mono);
    font-size: 0.625rem;
    background: var(--surface-subtle);
    padding: 1px 4px;
    border-radius: 3px;
    border: 1px solid var(--border);
  }

  /* ── Tier pills ── */
  .tier-pill {
    display: inline-block;
    padding: 2px 8px;
    border-radius: var(--radius-sm);
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border: 1px solid;
  }

  .tier-pill--explorer  { background: var(--surface-subtle); color: var(--text-muted); border-color: var(--border); }
  .tier-pill--business  { background: var(--brand-subtle); color: var(--brand); border-color: var(--brand-border); }
  .tier-pill--team      { background: var(--info-subtle); color: var(--info); border-color: var(--info-border); }
  .tier-pill--enterprise{ background: var(--success-subtle); color: var(--success); border-color: var(--success-border); }

  /* ── Grid ── */
  .content-grid {
    display: grid;
    grid-template-columns: 1fr 320px;
    gap: 1.5rem;
    align-items: start;
  }

  .actions-col, .details-col {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  /* ── Action cards ── */
  .action-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .action-card--muted { opacity: 0.65; }

  .action-card--danger { border-color: color-mix(in oklab, var(--error) 20%, var(--border)); }

  .action-card__header {
    display: flex;
    gap: 12px;
    align-items: flex-start;
  }

  .action-card__icon {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-md);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .action-card__icon--tier { background: var(--brand-subtle); color: var(--brand); border: 1px solid var(--brand-border); }
  .action-card__icon--ban { background: var(--error-subtle); color: var(--error); border: 1px solid var(--error-border); }
  .action-card__icon--verify { background: var(--success-subtle); color: var(--success); border: 1px solid var(--success-border); }

  .action-card__title {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 2px;
  }

  .action-card__desc {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .action-card__footer {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  /* ── Workspace memberships ── */
  .membership-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }
  .membership-row { display: flex; align-items: center; gap: 0.75rem; }
  .membership-row__name { flex: 1; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .membership-row__role { color: var(--text-muted); font-size: 0.75rem; text-transform: capitalize; }

  /* ── Confirm box ── */
  .confirm-box {
    padding: 0.875rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    display: flex;
    flex-direction: column;
    gap: 10px;
    animation: fade-in 0.15s ease;
  }

  @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }

  .confirm-box__text {
    font-size: 0.8125rem;
    color: var(--text-primary);
    margin: 0;
    line-height: 1.5;
  }

  .confirm-box__actions {
    display: flex;
    gap: 8px;
  }

  /* ── Guard notice ── */
  .guard-notice--warn {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 0.75rem;
    color: var(--warning);
    padding: 8px 10px;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-sm);
  }

  /* ── Form feedback ── */
  .form-error { font-size: 0.75rem; color: var(--error); margin: 0; }
  .form-success { font-size: 0.75rem; color: var(--success); margin: 0; }

  /* ── Detail card ── */
  .detail-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .detail-card__title {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin: 0;
  }

  .detail-list { display: flex; flex-direction: column; gap: 0; }

  .detail-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 0;
    border-bottom: 1px solid var(--border);
  }

  .detail-row:last-child { border-bottom: none; }

  .detail-row__key {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 500;
    flex-shrink: 0;
    min-width: 80px;
  }

  .detail-row__val {
    font-size: 0.8125rem;
    color: var(--text-primary);
    text-align: right;
    word-break: break-all;
  }

  .detail-row__val--mono {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: var(--surface-subtle);
    padding: 2px 5px;
    border-radius: 3px;
    border: 1px solid var(--border);
  }

  .pref-json {
    font-size: 0.6875rem;
    font-family: var(--font-mono);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.75rem;
    overflow-x: auto;
    color: var(--text-secondary);
    line-height: 1.6;
    max-height: 200px;
    overflow-y: auto;
    margin: 0;
    white-space: pre;
  }

  /* ── Danger zone ── */
  .danger-zone {
    padding: 1rem;
    background: color-mix(in oklab, var(--error) 5%, var(--surface-subtle));
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .danger-zone__label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--error);
  }

  .danger-zone__text {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .danger-zone__link {
    font-size: 0.75rem;
    color: var(--brand);
    text-decoration: none;
  }

  .danger-zone__link:hover { text-decoration: underline; }

  /* ── Spinner ── */
  .spinner {
    display: inline-block;
    width: 20px;
    height: 20px;
    border: 2px solid var(--border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── Responsive ── */
  @media (max-width: 800px) {
    .content-grid { grid-template-columns: 1fr; }
    .profile-card { flex-direction: column; text-align: center; }
    .profile-card__meta { justify-content: center; }
    .profile-card__name-row { justify-content: center; }
  }

  @media (max-width: 480px) {
    .page { padding: 1rem; }
  }
</style>
