<!-- src/routes/(app)/w/[workspaceSlug]/settings/security/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { TeamsWorkspaceSecurityPolicyResponse } from "$lib/api/types";
  import { workspaceSettingsHref, workspaceSettingsNav } from "$lib/config/workspace-settings-nav";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const currentPath = $derived($page.url.pathname);

  const settingsLinks = $derived(
    workspaceSettingsNav.map((item) => ({
      href: workspaceSettingsHref(slug, item.segment),
      label: item.label,
    }))
  );

  // Owner-only — GET/PATCH /workspaces/{id}/security-policy and the workspace ca-bundle
  // routes all reject non-owners with 403.
  const isOwner = $derived(workspace?.role === "owner");

  let policy = $state<TeamsWorkspaceSecurityPolicyResponse | null>(null);
  let loading = $state(true);
  let loadError = $state("");
  let savingVerifyFull = $state(false);
  let savingCaPinned = $state(false);
  // Set while a "turn this on" confirmation is showing — doc requires warning the user before
  // enabling, since it refuses future writes that don't comply. Disabling needs no confirmation.
  let pendingEnableField = $state<
    "require_verify_full_on_connections" | "require_ca_bundle_pinned" | null
  >(null);

  let uploadingCaBundle = $state(false);
  let removingCaBundle = $state(false);
  let confirmRemoveCaBundle = $state(false);
  let caBundleFileInput: HTMLInputElement | undefined = $state();

  async function load() {
    if (!workspace?.id || !isOwner) {
      loading = false;
      return;
    }
    loading = true;
    loadError = "";
    try {
      const result = await api.iam.teams.getWorkspaceSecurityPolicy(workspace.id);
      if (result.ok) {
        policy = result.data;
      } else {
        loadError = result.error.error ?? "Couldn't load security settings.";
      }
    } catch {
      loadError = "Network error loading security settings.";
    } finally {
      loading = false;
    }
  }

  // Turning a policy off needs no confirmation — it only relaxes future enforcement.
  // Turning one on is a warn-then-confirm flow (see pendingEnableField above).
  function requestToggle(field: "require_verify_full_on_connections" | "require_ca_bundle_pinned") {
    if (!policy) return;
    if (policy[field]) {
      commitToggle(field, false);
    } else {
      pendingEnableField = field;
    }
  }

  function cancelEnable() {
    pendingEnableField = null;
  }

  async function confirmEnable() {
    const field = pendingEnableField;
    pendingEnableField = null;
    if (field) await commitToggle(field, true);
  }

  async function commitToggle(
    field: "require_verify_full_on_connections" | "require_ca_bundle_pinned",
    next: boolean
  ) {
    if (!workspace?.id) return;
    const setSaving = field === "require_verify_full_on_connections"
      ? (v: boolean) => (savingVerifyFull = v)
      : (v: boolean) => (savingCaPinned = v);

    setSaving(true);
    try {
      const result = await api.iam.teams.updateWorkspaceSecurityPolicy(workspace.id, {
        [field]: next,
      });
      if (result.ok) {
        policy = result.data;
        toast.success(
          next ? "Policy enabled" : "Policy disabled",
          field === "require_verify_full_on_connections"
            ? "Future connections and SSL-mode switches now require verify-full."
            : "Future verify-full connections now require a pinned CA."
        );
      } else {
        const cls = api.iam.teams.classifyUpdateWorkspaceSecurityPolicyFailure(result);
        if (cls === "owner_role_required") {
          toast.error("Owner only", "Only the workspace owner can change this.");
        } else if (cls === "commit_conflict") {
          toast.error("Couldn't save", "Try again in a moment.");
        } else {
          toast.error("Couldn't update policy", result.error.error ?? "Try again.");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      setSaving(false);
    }
  }

  function pickCaBundleFile() {
    caBundleFileInput?.click();
  }

  async function onCaBundleFileSelected(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !workspace?.id) return;

    uploadingCaBundle = true;
    try {
      const pem = await file.text();
      const result = await api.iam.teams.uploadWorkspaceCaBundle(workspace.id, { pem });
      if (result.ok) {
        toast.success("Workspace CA bundle uploaded", "Run refresh on affected connections to verify.");
        await load();
      } else {
        const cls = api.iam.teams.classifyWorkspaceCaBundleUploadFailure(result);
        if (cls === "ca_bundle_invalid_pem") {
          toast.error("Invalid CA bundle", "That file didn't parse as a PEM-encoded certificate.");
        } else if (cls === "ca_bundle_too_large") {
          toast.error("CA bundle too large", "PEM must be 32 KiB or smaller.");
        } else if (cls === "owner_role_required") {
          toast.error("Owner only", "Only the workspace owner can upload a CA bundle.");
        } else {
          toast.error("Couldn't upload CA bundle", result.error.error ?? "Try again.");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      uploadingCaBundle = false;
    }
  }

  async function removeCaBundle() {
    if (!workspace?.id) return;
    removingCaBundle = true;
    try {
      const result = await api.iam.teams.deleteWorkspaceCaBundle(workspace.id);
      if (result.ok) {
        toast.success("Workspace CA bundle removed");
        confirmRemoveCaBundle = false;
        await load();
      } else {
        toast.error("Couldn't remove CA bundle", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error");
    } finally {
      removingCaBundle = false;
    }
  }

  onMount(load);
</script>

<svelte:head>
  <title>Security Settings — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="settings-page">
  <div class="settings-header">
    <div>
      <h1 class="settings-title">Security</h1>
      <p class="settings-desc">TLS enforcement and CA trust for every connection in this workspace.</p>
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

  {#if !isOwner}
    <div class="owner-only-notice">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <rect x="2" y="7" width="12" height="7" rx="1.5" stroke="currentColor" stroke-width="1.2"/>
        <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
      </svg>
      <p>Only the workspace owner can view or change security settings.</p>
    </div>
  {:else if loading}
    <div class="loading-state"><span class="spinner-sm"></span> Loading…</div>
  {:else if loadError}
    <div class="load-error">{loadError}</div>
  {:else}
    <section class="settings-section">
      <div class="section-meta">
        <h2 class="section-label">TLS policy</h2>
        <p class="section-hint">Hard-enforcement gates applied to future connection writes.</p>
      </div>

      <div class="section-body">
        <div class="policy-row">
          <div class="policy-row__info">
            <h3 class="policy-row__title">Require sslmode=verify-full on every connection</h3>
            <p class="policy-row__desc">
              Every new connection and SSL-mode switch in this workspace must use
              <code>verify-full</code> — the strongest option, checking both the certificate
              chain and hostname. A network attacker able to intercept traffic could otherwise
              present any TLS certificate and be accepted (see the SSL advisory on connections
              using <code>sslmode=require</code>). Existing connections keep working until
              switched — this only gates future writes.
            </p>
            {#if pendingEnableField === "require_verify_full_on_connections"}
              <div class="enable-warning">
                <p>
                  New connections and future SSL-mode switches will refuse anything other than
                  <code>verify-full</code>. Existing connections keep working until switched.
                </p>
                <div class="enable-warning__actions">
                  <button type="button" class="ca-btn" onclick={cancelEnable}>Cancel</button>
                  <button type="button" class="ca-btn ca-btn--primary" onclick={confirmEnable} disabled={savingVerifyFull}>
                    {savingVerifyFull ? "Enabling…" : "Enable"}
                  </button>
                </div>
              </div>
            {/if}
          </div>
          <button
            type="button"
            class="toggle-switch"
            class:toggle-switch--on={policy?.require_verify_full_on_connections}
            role="switch"
            aria-checked={policy?.require_verify_full_on_connections}
            aria-label="Require sslmode=verify-full on every connection"
            disabled={savingVerifyFull}
            onclick={() => requestToggle("require_verify_full_on_connections")}
          >
            <span class="toggle-switch__thumb"></span>
          </button>
        </div>

        <div class="policy-row">
          <div class="policy-row__info">
            <h3 class="policy-row__title">Require a pinned CA on every verify-full connection</h3>
            <p class="policy-row__desc">
              Every <code>verify-full</code> connection must carry a pinned CA bundle — a
              per-connection upload or this workspace-level one below. Removing the last pinned
              CA from a verify-full connection, or switching to verify-full without one, is
              refused. Trust never silently falls back to the OS store.
            </p>
            {#if pendingEnableField === "require_ca_bundle_pinned"}
              <div class="enable-warning">
                <p>
                  Every <code>verify-full</code> connection will need a pinned CA — a
                  per-connection bundle or this workspace-level one. Upload CA bundles to
                  existing verify-full connections first, or plan to migrate them to a weaker
                  sslmode; existing connections aren't re-verified retroactively.
                </p>
                <div class="enable-warning__actions">
                  <button type="button" class="ca-btn" onclick={cancelEnable}>Cancel</button>
                  <button type="button" class="ca-btn ca-btn--primary" onclick={confirmEnable} disabled={savingCaPinned}>
                    {savingCaPinned ? "Enabling…" : "Enable"}
                  </button>
                </div>
              </div>
            {/if}
          </div>
          <button
            type="button"
            class="toggle-switch"
            class:toggle-switch--on={policy?.require_ca_bundle_pinned}
            role="switch"
            aria-checked={policy?.require_ca_bundle_pinned}
            aria-label="Require a pinned CA on every verify-full connection"
            disabled={savingCaPinned}
            onclick={() => requestToggle("require_ca_bundle_pinned")}
          >
            <span class="toggle-switch__thumb"></span>
          </button>
        </div>
      </div>
    </section>

    <section class="settings-section">
      <div class="section-meta">
        <h2 class="section-label">Workspace CA bundle</h2>
        <p class="section-hint">
          Trusted for every verify-full/verify-ca connection in this workspace, layered under
          any per-connection pinned CA.
        </p>
      </div>

      <div class="section-body">
        <div class="ca-bundle-row">
          {#if policy?.ca_bundle_fingerprint}
            <code class="ca-fingerprint">sha256:{policy.ca_bundle_fingerprint.slice(0, 16)}…</code>
            <button type="button" class="ca-btn" onclick={pickCaBundleFile} disabled={uploadingCaBundle}>
              {uploadingCaBundle ? "Uploading…" : "Rotate"}
            </button>
            {#if confirmRemoveCaBundle}
              <button type="button" class="ca-btn ca-btn--danger" onclick={removeCaBundle} disabled={removingCaBundle}>
                {removingCaBundle ? "Removing…" : "Confirm remove"}
              </button>
              <button type="button" class="ca-btn" onclick={() => (confirmRemoveCaBundle = false)}>Cancel</button>
            {:else}
              <button type="button" class="ca-btn ca-btn--danger" onclick={() => (confirmRemoveCaBundle = true)}>Remove</button>
            {/if}
          {:else}
            <span class="field-hint">None set — connections fall back to per-connection bundles, then system + provider trust.</span>
            <button type="button" class="ca-btn" onclick={pickCaBundleFile} disabled={uploadingCaBundle}>
              {uploadingCaBundle ? "Uploading…" : "Upload CA bundle"}
            </button>
          {/if}
          <input
            type="file"
            accept=".pem,.crt,text/plain"
            class="ca-file-input"
            bind:this={caBundleFileInput}
            onchange={onCaBundleFileSelected}
          />
        </div>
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

  .owner-only-notice {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 1rem 1.25rem;
    margin-top: 1.5rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    color: var(--text-secondary);
  }

  .owner-only-notice p { margin: 0; font-size: 0.875rem; }

  .loading-state {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2rem 0;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  .load-error {
    padding: 1rem 1.25rem;
    margin-top: 1.5rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
    color: var(--error);
    font-size: 0.875rem;
  }

  .settings-section {
    display: grid;
    grid-template-columns: 200px 1fr;
    gap: 2rem;
    padding: 2rem 0;
    border-bottom: 1px solid var(--border);
  }

  .section-meta { padding-top: 2px; }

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
    gap: 1.25rem;
  }

  .field-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  /* ── Policy rows ── */
  .policy-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.25rem;
    padding: 1rem 1.125rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .policy-row__info { flex: 1; min-width: 0; }

  .policy-row__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 0.375rem;
  }

  .policy-row__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.55;
  }

  .policy-row__desc code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 4px;
    border-radius: var(--radius-xs);
  }

  .enable-warning {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    margin-top: 0.75rem;
    padding: 0.75rem 0.875rem;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
  }

  .enable-warning p {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .enable-warning p code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 4px;
    border-radius: var(--radius-xs);
  }

  .enable-warning__actions {
    display: flex;
    gap: 8px;
  }

  .ca-btn--primary {
    color: #fff;
    background: var(--brand);
    border-color: var(--brand);
  }
  .ca-btn--primary:hover:not(:disabled) { background: var(--brand-hover); }

  /* Toggle switch */
  .toggle-switch {
    position: relative;
    flex-shrink: 0;
    width: 40px;
    height: 22px;
    padding: 0;
    border-radius: 999px;
    background: var(--border);
    border: 1px solid var(--border-strong);
    cursor: pointer;
    transition: background 0.2s, border-color 0.2s;
    margin-top: 2px;
  }

  .toggle-switch:disabled { opacity: 0.6; cursor: wait; }

  .toggle-switch__thumb {
    position: absolute;
    left: 2px;
    top: 50%;
    transform: translateY(-50%);
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--surface);
    box-shadow: var(--shadow-xs);
    transition: left 0.2s;
  }

  .toggle-switch--on {
    background: var(--brand);
    border-color: var(--brand);
  }

  .toggle-switch--on .toggle-switch__thumb {
    left: calc(100% - 18px);
  }

  /* ── CA bundle ── */
  .ca-bundle-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .ca-fingerprint {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 2px 6px;
    border-radius: var(--radius-xs);
  }

  .ca-btn {
    padding: 0.375rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .ca-btn:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text-primary); }
  .ca-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  .ca-btn--danger { color: var(--error); border-color: var(--error-border); }
  .ca-btn--danger:hover:not(:disabled) { background: var(--error-subtle); }

  .ca-file-input { display: none; }

  .spinner-sm {
    width: 13px;
    height: 13px;
    border: 2px solid var(--border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  @media (max-width: 640px) {
    .settings-section { grid-template-columns: 1fr; gap: 1rem; }
    .policy-row { flex-direction: column; }
  }
</style>
