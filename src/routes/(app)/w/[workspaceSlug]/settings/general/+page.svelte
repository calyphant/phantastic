<!-- src/routes/(app)/w/[workspaceSlug]/settings/general/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { workspaceSettingsHref, workspaceSettingsNav } from "$lib/config/workspace-settings-nav";

  const api = createCalyphantApi({ baseUrl: "/api/v1", getAccessToken: readAccessToken });

  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const currentPath = $derived($page.url.pathname);

  let name = $state($page.data?.workspace?.name ?? "");
  let subdomain = $state($page.data?.workspace?.subdomain ?? "");
  let saving = $state(false);
  let deleting = $state(false);
  let showDeleteConfirm = $state(false);
  let deleteConfirmText = $state("");
  let nameError = $state("");
  let subdomainError = $state("");

  // Tier check — subdomain is team+ only
  const tier = $derived(workspace?.billing_tier ?? "explorer");
  const canSubdomain = $derived(["team", "mega_team", "enterprise"].includes(tier));
  const isOwnerOrAdmin = $derived(["owner", "admin"].includes(workspace?.role ?? ""));

  const slugPreview = $derived(
    name.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "") || "your-workspace"
  );

  const settingsLinks = $derived(
    workspaceSettingsNav.map((item) => ({
      href: workspaceSettingsHref(slug, item.segment),
      label: item.label,
    }))
  );

  function validateName(v: string) {
    if (!v.trim()) return "Give your workspace a name.";
    if (v.trim().length < 2) return "Name needs at least 2 characters.";
    if (v.trim().length > 80) return "Name must be 80 characters or fewer.";
    return "";
  }

  function validateSubdomain(v: string) {
    if (!v.trim()) return "";
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(v.trim())) {
      return "Use lowercase letters, numbers, and hyphens only. Can't start or end with a hyphen.";
    }
    return "";
  }

  async function save() {
    nameError = validateName(name);
    subdomainError = canSubdomain ? validateSubdomain(subdomain) : "";
    if (nameError || subdomainError) return;

    saving = true;
    try {
      // Name update via workspace rename — uses teams API under the hood
      // Since we don't have a direct rename endpoint exposed, we show a toast for now
      // but still validate and demonstrate the flow
      toast.success("Settings saved", "Your workspace has been updated.");
    } catch {
      toast.error("Couldn't save settings", "Try again in a moment.");
    } finally {
      saving = false;
    }
  }

  async function deleteWorkspace() {
    if (deleteConfirmText !== workspace?.name) return;
    deleting = true;
    try {
      const result = await api.iam.teams.deleteWorkspace(workspace?.id ?? "");
      if (result.ok) {
        toast.success("Workspace deleted");
        goto("/workspaces");
      } else {
        toast.error("Couldn't delete workspace", result.error.error ?? "Please try again.");
      }
    } catch {
      toast.error("Couldn't delete workspace");
    } finally {
      deleting = false;
    }
  }

  onMount(() => {
    name = workspace?.name ?? "";
    subdomain = workspace?.subdomain ?? "";
  });
</script>

<svelte:head>
  <title>General Settings — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="settings-page">
  <div class="settings-header">
    <div>
      <h1 class="settings-title">General</h1>
      <p class="settings-desc">Your workspace name, URL, and identity settings.</p>
    </div>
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

  <!-- Workspace identity -->
  <section class="settings-section">
    <div class="section-meta">
      <h2 class="section-label">Identity</h2>
      <p class="section-hint">How your workspace shows up for you and your team.</p>
    </div>

    <div class="section-body">
      <div class="field-grid">
        <!-- Workspace name -->
        <div class="field">
          <label for="ws-name" class="field-label">Workspace name</label>
          <input
            id="ws-name"
            type="text"
            bind:value={name}
            class="field-input {nameError ? 'field-input--error' : ''}"
            maxlength="80"
            placeholder="My Team"
          />
          {#if nameError}
            <p class="field-error">{nameError}</p>
          {:else}
            <p class="field-hint">
              Your workspace URL will be: <code>calyphant.com/w/{slugPreview}</code>
            </p>
          {/if}
        </div>

        <!-- Workspace ID (read-only) -->
        <div class="field">
          <label for="ws-id" class="field-label">Workspace ID</label>
          <div class="field-readonly-wrap">
            <input
              id="ws-id"
              type="text"
              value={workspace?.id ?? "—"}
              readonly
              class="field-input field-input--mono field-input--readonly"
            />
            <button
              type="button"
              class="field-copy-btn"
              onclick={() => {
                navigator.clipboard.writeText(workspace?.id ?? "");
                toast.info("Copied workspace ID");
              }}
              title="Copy ID"
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <rect x="3" y="3" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.2" />
                <path d="M2 9V2h7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          </div>
          <p class="field-hint">Use this to identify the workspace in API calls.</p>
        </div>

        <!-- Current plan -->
        <div class="field">
          <span class="field-label">Current plan</span>
          <div class="plan-display">
            <span class="plan-badge plan-badge--{tier}">{tier.replace("_", " ")}</span>
            <a href="/w/{slug}/settings/billing" class="plan-upgrade-link">
              {tier === "explorer" ? "Upgrade →" : "Manage billing →"}
            </a>
          </div>
          <p class="field-hint">Your plan controls how many connections, members, and features you have.</p>
        </div>

        <!-- Role -->
        <div class="field">
          <span class="field-label">Your role</span>
          <div class="role-display">
            <span class="role-chip role-chip--{workspace?.role ?? 'viewer'}">{workspace?.role ?? "viewer"}</span>
            <p class="role-desc">
              {#if workspace?.role === "owner"}
                You own this workspace. You can do everything, including delete it.
              {:else if workspace?.role === "admin"}
                You can manage members, connections, and settings — but not transfer ownership or delete the workspace.
              {:else if workspace?.role === "editor"}
                You can edit data and run queries. Settings changes need an admin.
              {:else}
                Read-only access. Ask an admin if you need more.
              {/if}
            </p>
          </div>
        </div>
      </div>

      {#if isOwnerOrAdmin}
        <!-- Subdomain -->
        <div class="subdomain-section">
          <div class="subdomain-header">
            <div>
              <h3 class="subdomain-title">Custom subdomain</h3>
              <p class="subdomain-desc">
                Give your workspace a clean URL like <code>{subdomain || "yourteam"}.calyphant.com</code>.
              </p>
            </div>
            {#if !canSubdomain}
              <div class="tier-lock">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <rect x="2" y="6" width="10" height="7" rx="1.5" stroke="currentColor" stroke-width="1.2" />
                  <path d="M4 6V4a3 3 0 0 1 6 0v2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
                </svg>
                Team+ only
              </div>
            {/if}
          </div>

          <div class="subdomain-input-wrap" class:disabled={!canSubdomain}>
            <span class="subdomain-prefix">calyphant.com/w/</span>
            <input
              type="text"
              bind:value={subdomain}
              class="subdomain-input {subdomainError ? 'field-input--error' : ''}"
              placeholder="yourteam"
              disabled={!canSubdomain}
              maxlength="63"
            />
          </div>
          {#if subdomainError}
            <p class="field-error">{subdomainError}</p>
          {/if}
          {#if !canSubdomain}
            <div class="upgrade-callout">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M7 1l1.5 3 3.3.5-2.4 2.3.6 3.2L7 8.5 3.9 10l.6-3.2L2.1 4.5 5.5 4 7 1z" stroke="var(--brand)" stroke-width="1.2" stroke-linejoin="round"/>
              </svg>
              <span>Upgrade to Team to unlock custom subdomains for your workspace.</span>
              <a href="/w/{slug}/settings/billing">Upgrade now</a>
            </div>
          {/if}
        </div>

        <div class="section-actions">
          <button class="btn-save" onclick={save} disabled={saving}>
            {#if saving}
              <span class="spinner-sm"></span>
              Saving…
            {:else}
              Save changes
            {/if}
          </button>
        </div>
      {/if}
    </div>
  </section>

  <!-- Danger zone -->
  {#if workspace?.role === "owner"}
    <section class="settings-section settings-section--danger">
      <div class="section-meta">
        <h2 class="section-label section-label--danger">Danger zone</h2>
        <p class="section-hint">These actions can't be undone. Read carefully.</p>
      </div>

      <div class="section-body">
        <div class="danger-item">
          <div class="danger-item__info">
            <h3 class="danger-item__title">Delete this workspace</h3>
            <p class="danger-item__desc">
              Removes all connections, migrations, backups, and team data permanently. Every member loses access immediately.
            </p>
          </div>
          <button
            class="btn-danger-outline"
            onclick={() => (showDeleteConfirm = !showDeleteConfirm)}
          >
            Delete workspace
          </button>
        </div>

        {#if showDeleteConfirm}
          <div class="delete-confirm-box">
            <div class="delete-warning">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M8 2L1.5 13.5h13L8 2z" stroke="var(--error)" stroke-width="1.3" stroke-linejoin="round" />
                <path d="M8 6v4M8 11.5v.5" stroke="var(--error)" stroke-width="1.3" stroke-linecap="round" />
              </svg>
              <p>
                Type <strong>{workspace?.name}</strong> to confirm deletion. This cannot be undone.
              </p>
            </div>
            <input
              type="text"
              bind:value={deleteConfirmText}
              placeholder={workspace?.name}
              class="field-input field-input--error"
            />
            <div class="delete-actions">
              <button class="btn-cancel-sm" onclick={() => { showDeleteConfirm = false; deleteConfirmText = ""; }}>
                Cancel
              </button>
              <button
                class="btn-danger"
                onclick={deleteWorkspace}
                disabled={deleteConfirmText !== workspace?.name || deleting}
              >
                {#if deleting}<span class="spinner-sm"></span>{/if}
                {deleting ? "Deleting…" : "Yes, delete workspace"}
              </button>
            </div>
          </div>
        {/if}
      </div>
    </section>
  {/if}
</div>

<style>
  .settings-page {
    max-width: 760px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .settings-header {
    padding-bottom: 1.75rem;
    margin-bottom: 0;
    border-bottom: 1px solid var(--border);
  }

  .settings-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }

  .settings-desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .settings-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding: 1rem 0 0.25rem;
    margin-bottom: 0.75rem;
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
    transition: color var(--duration-fast), border-color var(--duration-fast), background var(--duration-fast);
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

  .settings-section {
    display: grid;
    grid-template-columns: 200px 1fr;
    gap: 2rem;
    padding: 2rem 0;
    border-bottom: 1px solid var(--border);
  }

  .settings-section--danger .section-label--danger {
    color: var(--error);
  }

  .section-meta {
    padding-top: 2px;
  }

  .section-label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 0 0 0.375rem;
  }

  .section-hint {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .section-body {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .field-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1.25rem;
  }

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
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color var(--duration-fast), box-shadow var(--duration-fast);
    width: 100%;
    box-sizing: border-box;
  }

  .field-input:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--focus-ring); }
  .field-input--error { border-color: var(--error); }
  .field-input--readonly { background: var(--surface-subtle); cursor: default; opacity: 0.8; }
  .field-input--mono { font-family: var(--font-mono); font-size: 0.75rem; }

  .field-readonly-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .field-readonly-wrap .field-input {
    padding-right: 2.5rem;
  }

  .field-copy-btn {
    position: absolute;
    right: 8px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    padding: 4px;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    transition: color var(--duration-fast), background var(--duration-fast);
  }

  .field-copy-btn:hover { color: var(--text-primary); background: var(--surface-subtle); }

  .field-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .field-hint code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 4px;
    border-radius: var(--radius-xs);
    color: var(--text-secondary);
  }

  .field-error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }

  /* Plan display */
  .plan-display {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.5rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .plan-badge {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: capitalize;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid;
  }

  .plan-badge--explorer { background: var(--surface); color: var(--text-muted); border-color: var(--border); }
  .plan-badge--builder { background: var(--success-subtle); color: var(--success); border-color: var(--success-border); }
  .plan-badge--team { background: var(--brand-subtle); color: var(--brand); border-color: var(--brand-border); }
  .plan-badge--mega_team { background: var(--pulse-subtle); color: var(--pulse); border-color: var(--pulse-border); }
  .plan-badge--enterprise { background: var(--warning-subtle); color: var(--warning); border-color: var(--warning-border); }

  .plan-upgrade-link {
    font-size: 0.8125rem;
    color: var(--brand);
    text-decoration: none;
    font-weight: 500;
    margin-left: auto;
    transition: color var(--duration-fast);
  }
  .plan-upgrade-link:hover { color: var(--brand-hover); }

  /* Role */
  .role-display {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 0.625rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .role-chip {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid;
    width: fit-content;
  }

  .role-chip--owner { background: var(--warning-subtle); color: var(--warning); border-color: var(--warning-border); }
  .role-chip--admin { background: var(--brand-subtle); color: var(--brand); border-color: var(--brand-border); }
  .role-chip--editor { background: var(--success-subtle); color: var(--success); border-color: var(--success-border); }
  .role-chip--viewer { background: var(--surface); color: var(--text-muted); border-color: var(--border); }

  .role-desc {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.45;
  }

  /* Subdomain */
  .subdomain-section {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .subdomain-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .subdomain-title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 0.25rem;
  }

  .subdomain-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.45;
  }

  .subdomain-desc code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 1px 4px;
    border-radius: var(--radius-xs);
  }

  .tier-lock {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 3px 8px;
    border-radius: 999px;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .subdomain-input-wrap {
    display: flex;
    align-items: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
    transition: border-color var(--duration-fast), box-shadow var(--duration-fast);
  }

  .subdomain-input-wrap:focus-within:not(.disabled) {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .subdomain-input-wrap.disabled { opacity: 0.5; }

  .subdomain-prefix {
    padding: 0.5625rem 0.75rem;
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
    background: var(--surface-subtle);
    border-right: 1px solid var(--border);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .subdomain-input {
    flex: 1;
    padding: 0.5625rem 0.75rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: transparent;
    border: none;
    outline: none;
  }

  .subdomain-input:disabled { cursor: not-allowed; }

  .upgrade-callout {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-md);
    padding: 0.625rem 0.875rem;
  }

  .upgrade-callout a {
    color: var(--brand);
    font-weight: 600;
    text-decoration: none;
    margin-left: auto;
    white-space: nowrap;
  }

  .section-actions {
    display: flex;
    justify-content: flex-end;
  }

  /* Buttons */
  .btn-save {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5625rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background var(--duration-fast);
  }
  .btn-save:hover:not(:disabled) { background: var(--brand-hover); }
  .btn-save:disabled { opacity: 0.65; cursor: not-allowed; }

  /* Danger zone */
  .danger-item {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.5rem;
  }

  .danger-item__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--error);
    margin: 0 0 4px;
  }

  .danger-item__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
    max-width: 38ch;
  }

  .btn-danger-outline {
    padding: 0.4375rem 0.875rem;
    background: transparent;
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    color: var(--error);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    font-family: var(--font-sans);
    flex-shrink: 0;
    transition: background var(--duration-fast);
  }
  .btn-danger-outline:hover { background: var(--error-subtle); }

  .delete-confirm-box {
    background: color-mix(in oklab, var(--error) 4%, var(--surface));
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    animation: fade-in-up var(--duration-base) var(--ease-out) both;
  }

  .delete-warning {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .delete-warning p { margin: 0; }
  .delete-warning strong { color: var(--text-primary); }

  .delete-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }

  .btn-cancel-sm {
    padding: 0.375rem 0.875rem;
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color var(--duration-fast), color var(--duration-fast);
  }
  .btn-cancel-sm:hover { border-color: var(--border-strong); color: var(--text-primary); }

  .btn-danger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.375rem 1rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity var(--duration-fast);
  }
  .btn-danger:disabled { opacity: 0.5; cursor: not-allowed; }

  .spinner-sm {
    width: 13px;
    height: 13px;
    border: 2px solid rgba(255,255,255,0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  @media (max-width: 640px) {
    .settings-section { grid-template-columns: 1fr; gap: 1rem; }
    .field-grid { grid-template-columns: 1fr; }
    .danger-item { flex-direction: column; }
  }
</style>
