<!-- src/routes/(app)/settings/api-keys/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { SvelteDate } from "svelte/reactivity";
  import { createCalyphantApi } from "$lib/api";
  import BackLink from "$lib/components/ui/BackLink.svelte";
  import { detailCode, detailText } from "$lib/api/errors";
  import { toast } from "$lib/stores/toast.svelte";
  import { readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
  import { refreshAccountSession, refreshWorkspaceSession } from "$lib/utils/auth-session";

  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });

  interface WorkspaceOption {
    id: string;
    name: string;
  }

  interface ApiKey {
    id: string;
    name: string;
    preview: string;
    workspace_id: string;
    last_used_at: string | null;
    expires_at: string | null;
    created_at: string;
  }

  let keys = $state<ApiKey[]>([]);
  let loading = $state(true);
  let creating = $state(false);
  let revoking = $state<string | null>(null);

  // Create form
  let newName = $state("");
  let newExpiry = $state<"never" | "30d" | "90d" | "1y">("never");
  let nameError = $state("");
  let showCreateForm = $state(false);

  // Workspace scope for creation — POST /me/api-keys requires a
  // workspace-backed credential, so the new key must belong to one
  // workspace. Listing stays account-wide (no workspace filter).
  let workspaces = $state<WorkspaceOption[]>([]);
  let workspacesLoading = $state(false);
  let selectedWorkspaceId = $state("");
  let workspaceError = $state("");
  const selectedWorkspaceName = $derived(
    workspaces.find((w) => w.id === selectedWorkspaceId)?.name ?? ""
  );
  const workspaceNameById = $derived(Object.fromEntries(workspaces.map((w) => [w.id, w.name])));

  // Just-created key reveal
  let revealedKey = $state<{ id: string; key: string; name: string } | null>(null);
  let copied = $state(false);

  // Delete confirm
  let confirmRevokeId = $state<string | null>(null);

  const expiryOptions = [
    { value: "never", label: "Never expires" },
    { value: "30d", label: "30 days" },
    { value: "90d", label: "90 days" },
    { value: "1y", label: "1 year" },
  ];

  function expiryToDate(val: string): string | null {
    if (val === "never") return null;
    const d = new SvelteDate();
    if (val === "30d") d.setDate(d.getDate() + 30);
    else if (val === "90d") d.setDate(d.getDate() + 90);
    else if (val === "1y") d.setFullYear(d.getFullYear() + 1);
    return d.toISOString();
  }

  async function load() {
    loading = true;
    try {
      const result = await api.iam.users.getApiKeys();
      if (result.ok) {
        keys = result.data.api_keys ?? [];
      } else {
        toast.error("Couldn't load API keys", result.error.error ?? "Please try again.");
      }
    } catch {
      toast.error("Couldn't load API keys");
    } finally {
      loading = false;
    }
  }

  async function loadWorkspaces() {
    workspacesLoading = true;
    try {
      const result = await api.iam.teams.listWorkspaces();
      if (result.ok) {
        workspaces = (result.data.workspaces ?? []).map((w) => ({ id: w.id, name: w.name }));
        if (!selectedWorkspaceId && workspaces.length > 0) {
          selectedWorkspaceId = workspaces[0].id;
        }
      }
    } catch {
      // Leave the picker empty; create() surfaces the guidance.
    } finally {
      workspacesLoading = false;
    }
  }

  async function create() {
    nameError = "";
    workspaceError = "";
    if (!newName.trim()) {
      nameError = "Give your key a name.";
      return;
    }
    if (newName.trim().length > 100) {
      nameError = "Name must be under 100 characters.";
      return;
    }
    if (!selectedWorkspaceId) {
      workspaceError = "Pick a workspace — new keys belong to one workspace.";
      if (!workspacesLoading && workspaces.length === 0) {
        workspaceError = "Create a workspace first — keys live inside one.";
      }
      return;
    }

    // Creation requires a workspace-backed session: the backend derives the
    // key's scope from the credential, not the body. Mint a fresh token for
    // the SELECTED workspace (POST /refresh {workspace_id}) so the scope
    // always matches the picker — no workspace visit needed. workspace_id
    // only echoes intent and must match that credential.
    creating = true;
    try {
      const session = await refreshWorkspaceSession(selectedWorkspaceId);
      if (!session.ok) {
        workspaceError = "Couldn't reach that workspace — log in again and retry.";
        toast.error(
          "Workspace session failed",
          session.message ?? "Log in again, then try once more."
        );
        return;
      }
      const result = await api.iam.users.createApiKey(
        {
          name: newName.trim(),
          expires_at: expiryToDate(newExpiry),
          workspace_id: selectedWorkspaceId,
        },
        session.accessToken
      );
      if (!result.ok) {
        const status = result.error.status;
        const failureText =
          detailCode(result.error.detail) ?? detailText(result.error.detail) ?? "";
        if (status === 400 || failureText.includes("Workspace context is required")) {
          workspaceError = "That workspace didn't accept the scope — pick it again.";
        } else if (status === 403) {
          workspaceError = "You're not a member of that workspace anymore — pick another one.";
        }
        toast.error("Couldn't create key", result.error.error ?? "Something went wrong.");
        return;
      }
      const data = result.data;
      revealedKey = { id: data.id, key: data.key, name: data.name };
      showCreateForm = false;
      newName = "";
      newExpiry = "never";
      await load();
    } catch {
      toast.error("Network error", "Check your connection.");
    } finally {
      creating = false;
    }
  }

  async function revoke(id: string) {
    revoking = id;
    try {
      const result = await api.iam.users.deleteApiKey(id);
      if (result.ok) {
        keys = keys.filter((k) => k.id !== id);
        toast.success("Key revoked");
        if (confirmRevokeId === id) confirmRevokeId = null;
      } else {
        toast.error("Couldn't revoke key");
      }
    } catch {
      toast.error("Network error");
    } finally {
      revoking = null;
    }
  }

  async function copyKey(key: string) {
    await navigator.clipboard.writeText(key).catch(() => {});
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }

  function relTime(iso: string | null): string {
    if (!iso) return "Never";
    const diff = Date.now() - new Date(iso).getTime();
    if (diff < 60000) return "Just now";
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  function isExpired(iso: string | null): boolean {
    if (!iso) return false;
    return new Date(iso) < new Date();
  }

  function formatDate(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  onMount(() => {
    load();
    loadWorkspaces();
  });
</script>

<svelte:head>
  <title>API Keys — Calyphant Settings</title>
</svelte:head>

<div class="page">
  <BackLink href="/settings" label="Settings" />
  <div class="page-header">
    <div>
      <h1 class="page-title">API Keys</h1>
      <p class="page-sub">
        Use keys to talk to the Calyphant API directly from your own scripts or apps. Treat them
        like passwords — don't share them.
      </p>
    </div>
    {#if !showCreateForm && !revealedKey}
      <button class="btn-create" onclick={() => (showCreateForm = true)}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
          ><path
            d="M7 2v10M2 7h10"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          /></svg
        >
        New key
      </button>
    {/if}
  </div>

  <!-- One-time reveal banner -->
  {#if revealedKey}
    <div class="reveal-banner" role="alert">
      <div class="reveal-banner__head">
        <div class="reveal-banner__icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
            ><circle cx="8" cy="8" r="6.5" stroke="var(--warning)" stroke-width="1.2" /><path
              d="M8 5v3.5M8 10.5v.5"
              stroke="var(--warning)"
              stroke-width="1.4"
              stroke-linecap="round"
            /></svg
          >
        </div>
        <div>
          <p class="reveal-banner__title">Save this key — you won't see it again</p>
          <p class="reveal-banner__sub">
            Key "<strong>{revealedKey.name}</strong>" was created. Copy it now. We can't show it
            again after you close this.
          </p>
        </div>
      </div>
      <div class="reveal-banner__key-row">
        <code class="reveal-banner__key">{revealedKey.key}</code>
        <button
          class="reveal-banner__copy {copied ? 'reveal-banner__copy--done' : ''}"
          onclick={() => copyKey(revealedKey!.key)}
        >
          {#if copied}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
              ><path
                d="M2 7l3.5 3.5L12 3"
                stroke="var(--success)"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              /></svg
            >
            Copied!
          {:else}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
              ><rect
                x="3"
                y="3"
                width="8"
                height="8"
                rx="1"
                stroke="currentColor"
                stroke-width="1.2"
              /><path
                d="M2 9V2h7"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              /></svg
            >
            Copy key
          {/if}
        </button>
      </div>
      <button class="reveal-banner__dismiss" onclick={() => (revealedKey = null)}>
        I've saved it — dismiss
      </button>
    </div>
  {/if}

  <!-- Create form -->
  {#if showCreateForm}
    <div class="create-card">
      <div class="create-card__head">
        <h2 class="create-card__title">Create a new API key</h2>
        <button
          class="create-card__close"
          aria-label="Close create form"
          onclick={() => {
            showCreateForm = false;
            nameError = "";
            newName = "";
          }}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
            ><path
              d="M2 2l10 10M12 2L2 12"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            /></svg
          >
        </button>
      </div>

      <div class="create-card__body">
        <div class="field">
          <label for="key-name" class="field-label">Key name</label>
          <input
            id="key-name"
            type="text"
            bind:value={newName}
            placeholder="e.g. CI/CD pipeline, Local dev"
            class="field-input {nameError ? 'field-input--error' : ''}"
            maxlength="100"
            onkeydown={(e) => e.key === "Enter" && create()}
          />
          {#if nameError}<p class="field-error">{nameError}</p>{/if}
          <p class="field-hint">Give it a name you'll recognize. You can't rename it later.</p>
        </div>

        <div class="field">
          <label for="key-expiry" class="field-label">Expiry</label>
          <select id="key-expiry" bind:value={newExpiry} class="field-select">
            {#each expiryOptions as opt (opt.value)}
              <option value={opt.value}>{opt.label}</option>
            {/each}
          </select>
          <p class="field-hint">
            Keys that expire are safer. If your key leaks, it won't last forever.
          </p>
        </div>

        <div class="field">
          <label for="key-workspace" class="field-label">Workspace</label>
          <select
            id="key-workspace"
            bind:value={selectedWorkspaceId}
            class="field-select {workspaceError ? 'field-input--error' : ''}"
            disabled={workspacesLoading || workspaces.length === 0}
          >
            {#if workspacesLoading}
              <option value="">Loading workspaces…</option>
            {:else if workspaces.length === 0}
              <option value="">No workspaces yet</option>
            {:else}
              {#each workspaces as ws (ws.id)}
                <option value={ws.id}>{ws.name}</option>
              {/each}
            {/if}
          </select>
          {#if workspaceError}<p class="field-error">{workspaceError}</p>{/if}
          <p class="field-hint">
            Keys belong to one workspace and inherit its access. We open the workspace session for
            you when you create the key. The list above is account-wide across all workspaces.
          </p>
        </div>
      </div>

      <div class="create-card__footer">
        <button
          class="btn-cancel"
          onclick={() => {
            showCreateForm = false;
            nameError = "";
            newName = "";
          }}>Cancel</button
        >
        <button class="btn-save" onclick={create} disabled={creating}>
          {#if creating}
            <span class="spinner spinner--sm"></span>
            Creating…
          {:else}
            Create key
          {/if}
        </button>
      </div>
    </div>
  {/if}

  <!-- Keys list -->
  <div class="keys-section">
    {#if loading}
      <div class="keys-list">
        {#each { length: 3 } as _, i (i)}
          <div class="key-row-skeleton">
            <div
              class="skeleton"
              style="width: {100 + i * 40}px; height: 13px; border-radius: 4px;"
            ></div>
            <div class="skeleton" style="width: 80px; height: 11px; border-radius: 4px;"></div>
          </div>
        {/each}
      </div>
    {:else if keys.length === 0}
      <div class="empty-state">
        <div class="empty-state__icon">
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
            <rect
              x="3"
              y="3"
              width="26"
              height="26"
              rx="5"
              stroke="var(--border-strong)"
              stroke-width="1.5"
            />
            <path
              d="M16 10v8M12 14h8"
              stroke="var(--text-muted)"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <p class="empty-state__title">No API keys yet</p>
        <p class="empty-state__sub">
          Create a key to start using the Calyphant API in your own code.
        </p>
        <button class="btn-create" onclick={() => (showCreateForm = true)}
          >Create your first key</button
        >
      </div>
    {:else}
      <div class="keys-table-wrap">
        <table class="keys-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Key preview</th>
              <th>Last used</th>
              <th>Expires</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each keys as key (key.id)}
              <tr class="key-row {isExpired(key.expires_at) ? 'key-row--expired' : ''}">
                <td class="key-row__name">
                  <span
                    class="key-dot {isExpired(key.expires_at)
                      ? 'key-dot--expired'
                      : 'key-dot--active'}"
                  ></span>
                  <div>
                    <p class="key-name">{key.name}</p>
                    <p class="key-created">
                      Created {relTime(key.created_at)} · {workspaceNameById[key.workspace_id] ??
                        `Workspace ${key.workspace_id.slice(0, 8)}…`}
                    </p>
                  </div>
                </td>
                <td>
                  <code class="key-preview">{key.preview}••••••••••••••••</code>
                </td>
                <td class="key-meta">{key.last_used_at ? relTime(key.last_used_at) : "Never"}</td>
                <td class="key-meta {isExpired(key.expires_at) ? 'key-meta--expired' : ''}">
                  {#if isExpired(key.expires_at)}
                    <span class="expired-badge">Expired</span>
                  {:else}
                    {formatDate(key.expires_at)}
                  {/if}
                </td>
                <td class="key-row__action">
                  {#if confirmRevokeId === key.id}
                    <div class="revoke-confirm">
                      <span class="revoke-confirm__msg">Revoke this key?</span>
                      <button
                        class="revoke-btn revoke-btn--danger"
                        onclick={() => revoke(key.id)}
                        disabled={revoking === key.id}
                      >
                        {revoking === key.id ? "Revoking…" : "Yes, revoke"}
                      </button>
                      <button class="revoke-btn" onclick={() => (confirmRevokeId = null)}
                        >Cancel</button
                      >
                    </div>
                  {:else}
                    <button
                      class="revoke-icon-btn"
                      onclick={() => (confirmRevokeId = key.id)}
                      title="Revoke key"
                      aria-label="Revoke key"
                    >
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                        <path
                          d="M2 2l10 10M12 2L2 12"
                          stroke="currentColor"
                          stroke-width="1.3"
                          stroke-linecap="round"
                        />
                      </svg>
                    </button>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </div>

  <!-- Security note -->
  <div class="security-note">
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
      ><path
        d="M7 1.5L2 4v4c0 2.5 2.1 4.8 5 5.4 2.9-.7 5-2.9 5-5.4V4L7 1.5z"
        stroke="var(--text-muted)"
        stroke-width="1.2"
        stroke-linejoin="round"
      /></svg
    >
    <p>
      Keys authenticate as you. They have full access to your account. If a key leaks, revoke it
      immediately. Never commit keys to version control.
    </p>
  </div>
</div>

<style>
  .page {
    max-width: 760px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
  }

  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.75rem;
    padding-bottom: 1.5rem;
    border-bottom: 1px solid var(--border);
  }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }

  .page-sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    max-width: 50ch;
    line-height: 1.5;
  }

  /* Create button */
  .btn-create {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--duration-fast);
    flex-shrink: 0;
  }

  .btn-create:hover {
    background: var(--brand-hover);
  }

  /* Reveal banner */
  .reveal-banner {
    border: 1px solid var(--warning-border);
    background: color-mix(in oklab, var(--warning) 5%, var(--surface));
    border-radius: var(--radius-lg);
    padding: 1.25rem;
    margin-bottom: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    animation: fade-in-up var(--duration-base) var(--ease-out) both;
  }

  .reveal-banner__head {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  .reveal-banner__icon {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .reveal-banner__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .reveal-banner__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.4;
  }

  .reveal-banner__sub strong {
    color: var(--text-primary);
    font-weight: 600;
  }

  .reveal-banner__key-row {
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.625rem 0.875rem;
  }

  .reveal-banner__key {
    flex: 1;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    word-break: break-all;
    user-select: all;
    background: none;
    border: none;
    padding: 0;
  }

  .reveal-banner__copy {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.375rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    white-space: nowrap;
    font-family: var(--font-sans);
    transition: all var(--duration-fast);
    flex-shrink: 0;
  }

  .reveal-banner__copy:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .reveal-banner__copy--done {
    color: var(--success);
    border-color: var(--success-border);
  }

  .reveal-banner__dismiss {
    background: none;
    border: none;
    font-size: 0.8125rem;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    align-self: flex-start;
    padding: 0;
    transition: color var(--duration-fast);
  }

  .reveal-banner__dismiss:hover {
    color: var(--text-secondary);
  }

  /* Create card */
  .create-card {
    border: 1px solid var(--brand-border);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
    border-radius: var(--radius-lg);
    margin-bottom: 1.5rem;
    overflow: hidden;
    animation: fade-in-up var(--duration-base) var(--ease-out) both;
  }

  .create-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .create-card__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .create-card__close {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    padding: 4px;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    transition:
      color var(--duration-fast),
      background var(--duration-fast);
  }

  .create-card__close:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .create-card__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .create-card__footer {
    padding: 1rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  /* Fields */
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
    padding: 0.5625rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition:
      border-color var(--duration-fast),
      box-shadow var(--duration-fast);
    box-sizing: border-box;
    width: 100%;
    max-width: 380px;
  }

  .field-input::placeholder {
    color: var(--text-muted);
  }
  .field-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .field-input--error {
    border-color: var(--error);
  }

  .field-select {
    padding: 0.5625rem 0.75rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color var(--duration-fast);
    width: 200px;
  }

  .field-select:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .field-error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }

  .field-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  /* Buttons */
  .btn-cancel {
    padding: 0.5rem 1rem;
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    color: var(--text-secondary);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    transition:
      border-color var(--duration-fast),
      color var(--duration-fast);
  }

  .btn-cancel:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-save {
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

  .btn-save:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-save:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* Keys table */
  .keys-section {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    background: var(--surface);
  }

  .keys-table-wrap {
    overflow-x: auto;
  }

  .keys-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.8125rem;
  }

  .keys-table th {
    text-align: left;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    white-space: nowrap;
  }

  .key-row td {
    padding: 1rem;
    border-bottom: 1px solid var(--border);
    vertical-align: middle;
  }

  .key-row:last-child td {
    border-bottom: none;
  }
  .key-row:hover td {
    background: var(--surface-subtle);
  }
  .key-row--expired td {
    opacity: 0.65;
  }

  .key-row__name {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  .key-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
    margin-top: 4px;
  }

  .key-dot--active {
    background: var(--success);
    box-shadow: 0 0 0 2px var(--success-subtle);
  }
  .key-dot--expired {
    background: var(--text-muted);
  }

  .key-name {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-primary);
    margin: 0 0 2px;
  }

  .key-created {
    font-size: 0.6875rem;
    color: var(--text-muted);
    margin: 0;
  }

  .key-preview {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 2px 7px;
    border-radius: var(--radius-sm);
    white-space: nowrap;
    background: none;
    border: none;
    padding: 0;
    font-size: 0.8125rem;
    letter-spacing: 0.03em;
  }

  .key-meta {
    color: var(--text-secondary);
    white-space: nowrap;
    font-size: 0.8125rem;
  }

  .key-meta--expired {
    color: var(--error);
  }

  .expired-badge {
    display: inline-flex;
    align-items: center;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--error);
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    padding: 1px 6px;
    border-radius: 999px;
  }

  .key-row__action {
    text-align: right;
  }

  .revoke-icon-btn {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    padding: 5px;
    border-radius: var(--radius-sm);
    display: inline-flex;
    align-items: center;
    transition:
      background var(--duration-fast),
      color var(--duration-fast);
  }

  .revoke-icon-btn:hover {
    background: var(--error-subtle);
    color: var(--error);
  }

  .revoke-confirm {
    display: flex;
    align-items: center;
    gap: 8px;
    justify-content: flex-end;
  }

  .revoke-confirm__msg {
    font-size: 0.75rem;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .revoke-btn {
    padding: 3px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: none;
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    color: var(--text-secondary);
    transition: all var(--duration-fast);
    white-space: nowrap;
  }

  .revoke-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .revoke-btn--danger {
    background: var(--error);
    border-color: var(--error);
    color: #fff;
  }

  .revoke-btn--danger:hover {
    filter: brightness(1.08);
  }
  .revoke-btn--danger:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* Skeleton */
  .key-row-skeleton {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem;
    border-bottom: 1px solid var(--border);
  }

  .key-row-skeleton:last-child {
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

  /* Empty state */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 3.5rem 2rem;
    text-align: center;
  }

  .empty-state__icon {
    opacity: 0.5;
  }

  .empty-state__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-state__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 30ch;
    line-height: 1.5;
  }

  /* Security note */
  .security-note {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-top: 1.25rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }

  .security-note svg {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .security-note p {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.55;
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  .spinner--sm {
    width: 12px;
    height: 12px;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 640px) {
    .page-header {
      flex-direction: column;
      align-items: flex-start;
    }
    .keys-table th:nth-child(3),
    .keys-table td:nth-child(3) {
      display: none;
    }
    .field-input,
    .field-select {
      max-width: 100%;
      width: 100%;
    }
  }
</style>
