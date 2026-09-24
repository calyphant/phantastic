<!-- src/routes/(app)/w/[workspaceSlug]/settings/share-links/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import BackLink from "$lib/components/ui/BackLink.svelte";
  import type { TeamsWorkspaceShareLink } from "$lib/api/types";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const workspace = $derived($page.data?.workspace);
  const currentUser = $derived($page.data?.user);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);

  // Role gate — admin+ only can manage share links
  const myRole = $derived(workspace?.role ?? "viewer");
  const canManage = $derived(["owner", "admin"].includes(myRole));

  let links = $state<TeamsWorkspaceShareLink[]>([]);
  let loading = $state(true);
  let creating = $state(false);
  let revoking = $state<string | null>(null);
  let confirmRevoke = $state<string | null>(null);
  let showCreateForm = $state(false);
  let copyStates = $state<Record<string, boolean>>({});

  // Form fields
  let label = $state("");
  let expiry = $state<"never" | "7d" | "30d" | "90d">("30d");
  let maxUses = $state<"unlimited" | "1" | "5" | "10" | "50">("unlimited");
  let labelError = $state("");

  const expiryOptions = [
    { value: "never", label: "Never" },
    { value: "7d", label: "7 days" },
    { value: "30d", label: "30 days" },
    { value: "90d", label: "90 days" },
  ];

  const maxUsesOptions = [
    { value: "unlimited", label: "Unlimited uses" },
    { value: "1", label: "1 use (single access)" },
    { value: "5", label: "5 uses" },
    { value: "10", label: "10 uses" },
    { value: "50", label: "50 uses" },
  ];

  function expiryToDays(val: string): number | null {
    if (val === "never") return null;
    return parseInt(val);
  }

  function maxUsesToNum(val: string): number | null {
    if (val === "unlimited") return null;
    return parseInt(val);
  }

  async function load() {
    loading = true;
    try {
      const result = await api.iam.teams.listWorkspaceShareLinks(workspace?.id);
      if (result.ok) {
        links = result.data.share_links ?? [];
      } else {
        const cls = api.iam.teams.classifyListWorkspaceShareLinksFailure(result);
        toast.error("Couldn't load share links", shareLinkFailureMessage(cls));
      }
    } catch {
      toast.error("Couldn't load share links");
    } finally {
      loading = false;
    }
  }

  async function create() {
    labelError = "";
    if (!label.trim()) {
      labelError = "Give this link a label so you remember what it's for.";
      return;
    }

    creating = true;
    try {
      const result = await api.iam.teams.createWorkspaceShareLink(workspace?.id, {
        label: label.trim(),
        expires_in_days: expiryToDays(expiry),
        max_uses: maxUsesToNum(maxUses),
      });
      if (!result.ok) {
        const cls = api.iam.teams.classifyCreateWorkspaceShareLinkFailure(result);
        toast.error("Couldn't create share link", shareLinkFailureMessage(cls));
        return;
      }
      toast.success("Share link created", "Ready to send.");
      label = "";
      expiry = "30d";
      maxUses = "unlimited";
      showCreateForm = false;
      await load();
    } catch {
      toast.error("Network error");
    } finally {
      creating = false;
    }
  }

  function shareLinkFailureMessage(cls: string): string {
    const messages: Record<string, string> = {
      admin_role_required: "Only admins and owners can manage share links.",
      workspace_not_found: "This workspace no longer exists.",
      share_link_not_found: "That link no longer exists.",
    };
    return messages[cls] ?? "Please try again.";
  }

  async function revoke(token: string) {
    revoking = token;
    try {
      const result = await api.iam.teams.revokeWorkspaceShareLink(workspace?.id, token);
      if (result.ok) {
        links = links.filter((l) => l.token !== token);
        confirmRevoke = null;
        toast.success("Link revoked", "Anyone using this link is now locked out.");
      } else {
        const cls = api.iam.teams.classifyRevokeWorkspaceShareLinkFailure(result);
        toast.error("Couldn't revoke link", shareLinkFailureMessage(cls));
      }
    } catch {
      toast.error("Network error");
    } finally {
      revoking = null;
    }
  }

  async function copyLink(url: string, token: string) {
    try {
      await navigator.clipboard.writeText(url);
      copyStates = { ...copyStates, [token]: true };
      setTimeout(() => {
        copyStates = { ...copyStates, [token]: false };
      }, 2000);
    } catch {
      toast.error("Couldn't copy to clipboard");
    }
  }

  function relTime(iso: string | null): string {
    if (!iso) return "Never";
    const d = new Date(iso);
    if (d < new Date()) return "Expired";
    const diff = d.getTime() - Date.now();
    const days = Math.ceil(diff / 86400000);
    if (days === 1) return "1 day left";
    if (days < 30) return `${days} days left`;
    const months = Math.ceil(days / 30);
    return `~${months} months left`;
  }

  function isExpired(iso: string | null): boolean {
    if (!iso) return false;
    return new Date(iso) < new Date();
  }

  function usagePercent(link: TeamsWorkspaceShareLink): number | null {
    if (!link.max_uses) return null;
    return Math.round((link.use_count / link.max_uses) * 100);
  }

  onMount(load);
</script>

<svelte:head>
  <title>Share Links — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="page">
  <BackLink href="/w/{slug}/settings" label="Settings" />
  <!-- Header -->
  <div class="page-header">
    <div>
      <h1 class="page-title">Share Links</h1>
      <p class="page-desc">
        Share links give anyone read-only access to this workspace — no account needed. Great for
        clients or stakeholders who just need to see the data.
      </p>
    </div>
    {#if canManage && !showCreateForm}
      <button class="btn-create" onclick={() => (showCreateForm = true)}>
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path
            d="M6.5 1v11M1 6.5h11"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
        New link
      </button>
    {/if}
  </div>

  <!-- Role gate notice -->
  {#if !canManage}
    <div class="role-notice">
      <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
        <rect
          x="1.5"
          y="6"
          width="12"
          height="8"
          rx="1.5"
          stroke="var(--text-muted)"
          stroke-width="1.2"
        />
        <path
          d="M4 6V4.5a3.5 3.5 0 0 1 7 0V6"
          stroke="var(--text-muted)"
          stroke-width="1.2"
          stroke-linecap="round"
        />
      </svg>
      <p>
        Only admins and owners can create or revoke share links. You can see them but can't change
        them.
      </p>
    </div>
  {/if}

  <!-- Create form -->
  {#if showCreateForm && canManage}
    <div class="create-card">
      <div class="create-card__head">
        <h2 class="create-card__title">Create a share link</h2>
        <button
          class="close-btn"
          onclick={() => {
            showCreateForm = false;
            label = "";
            labelError = "";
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

      <div class="create-card__body">
        <div class="fields-row">
          <!-- Label -->
          <div class="field field--wide">
            <label for="link-label" class="field-label">Label <span class="req">*</span></label>
            <input
              id="link-label"
              type="text"
              bind:value={label}
              class="field-input {labelError ? 'field-input--error' : ''}"
              placeholder="e.g. {currentUser?.full_name?.split(' ')[0]
                ? `${currentUser.full_name.split(' ')[0]}'s review`
                : 'Client review'}, Q4 board access"
              maxlength="80"
              onkeydown={(e) => e.key === "Enter" && create()}
            />
            {#if labelError}<p class="field-error">{labelError}</p>{/if}
            <p class="field-hint">A name to help you remember what this link is for.</p>
          </div>

          <!-- Expiry -->
          <div class="field">
            <label for="link-expiry" class="field-label">Expires</label>
            <select id="link-expiry" bind:value={expiry} class="field-select">
              {#each expiryOptions as opt (opt.value)}
                <option value={opt.value}>{opt.label}</option>
              {/each}
            </select>
          </div>

          <!-- Max uses -->
          <div class="field">
            <label for="link-uses" class="field-label">Max uses</label>
            <select id="link-uses" bind:value={maxUses} class="field-select">
              {#each maxUsesOptions as opt (opt.value)}
                <option value={opt.value}>{opt.label}</option>
              {/each}
            </select>
          </div>
        </div>

        <!-- What they'll see -->
        <div class="preview-notice">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="7" cy="7" r="5.5" stroke="var(--info)" stroke-width="1.2" />
            <path
              d="M7 6.5v3.5M7 5V5"
              stroke="var(--info)"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
          <p>
            People with this link get <strong>read-only viewer access</strong> — they can browse tables
            and schema but can't change anything. No sign-up required.
          </p>
        </div>
      </div>

      <div class="create-card__footer">
        <button
          class="btn-cancel"
          onclick={() => {
            showCreateForm = false;
            label = "";
            labelError = "";
          }}
        >
          Cancel
        </button>
        <button class="btn-save" onclick={create} disabled={creating}>
          {#if creating}
            <span class="spinner-sm"></span>
            Creating…
          {:else}
            Create link
          {/if}
        </button>
      </div>
    </div>
  {/if}

  <!-- Links list -->
  <div class="links-section">
    {#if loading}
      {#each { length: 3 } as _, i (i)}
        <div class="link-skeleton">
          <div
            class="skeleton"
            style="width: {120 + i * 30}px; height: 13px; border-radius: 4px;"
          ></div>
          <div class="skeleton" style="width: 200px; height: 11px; border-radius: 4px;"></div>
        </div>
      {/each}
    {:else if links.length === 0}
      <div class="empty-state">
        <div class="empty-icon">
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
            <path
              d="M20 8.5H24a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h4"
              stroke="var(--border-strong)"
              stroke-width="1.5"
              stroke-linecap="round"
            />
            <rect
              x="11"
              y="5.5"
              width="10"
              height="6"
              rx="2"
              stroke="var(--border-strong)"
              stroke-width="1.5"
            />
            <path
              d="M12 17l2.5 2.5L21 13"
              stroke="var(--border-strong)"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>
        <p class="empty-title">No share links yet</p>
        <p class="empty-sub">
          Create a link to give clients or external users read-only access — no login needed.
        </p>
        {#if canManage}
          <button class="btn-create" onclick={() => (showCreateForm = true)}
            >Create your first link</button
          >
        {/if}
      </div>
    {:else}
      <div class="links-list">
        {#each links as link (link.id)}
          <div class="link-card {isExpired(link.expires_at) ? 'link-card--expired' : ''}">
            <!-- Top row -->
            <div class="link-card__top">
              <div class="link-meta">
                <div
                  class="link-status-dot {isExpired(link.expires_at)
                    ? 'dot--expired'
                    : 'dot--active'}"
                ></div>
                <div>
                  <p class="link-label-text">{link.label}</p>
                  <p class="link-role-pill">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <path
                        d="M1 9.5a4.5 4.5 0 0 1 9 0"
                        stroke="currentColor"
                        stroke-width="1.1"
                        stroke-linecap="round"
                      />
                      <circle cx="5.5" cy="4" r="2" stroke="currentColor" stroke-width="1.1" />
                    </svg>
                    Viewer (read-only)
                  </p>
                </div>
              </div>

              <div class="link-actions">
                {#if !isExpired(link.expires_at)}
                  <button
                    class="copy-btn {copyStates[link.token] ? 'copy-btn--done' : ''}"
                    onclick={() => copyLink(link.share_url, link.token)}
                    title="Copy link"
                  >
                    {#if copyStates[link.token]}
                      <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                        <path
                          d="M2 6.5l2.5 2.5L11 3"
                          stroke="var(--success)"
                          stroke-width="1.4"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                      Copied!
                    {:else}
                      <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                        <rect
                          x="3"
                          y="3"
                          width="7.5"
                          height="7.5"
                          rx="1"
                          stroke="currentColor"
                          stroke-width="1.2"
                        />
                        <path
                          d="M2 9V2h7"
                          stroke="currentColor"
                          stroke-width="1.2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                      Copy link
                    {/if}
                  </button>
                {/if}

                {#if canManage}
                  {#if confirmRevoke === link.token}
                    <div class="revoke-confirm">
                      <span>Revoke?</span>
                      <button
                        class="revoke-yes"
                        onclick={() => revoke(link.token)}
                        disabled={revoking === link.token}
                      >
                        {revoking === link.token ? "…" : "Yes"}
                      </button>
                      <button class="revoke-no" onclick={() => (confirmRevoke = null)}>No</button>
                    </div>
                  {:else}
                    <button
                      class="revoke-btn"
                      onclick={() => (confirmRevoke = link.token)}
                      title="Revoke link"
                    >
                      <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                        <path
                          d="M2 2l9 9M11 2L2 11"
                          stroke="currentColor"
                          stroke-width="1.3"
                          stroke-linecap="round"
                        />
                      </svg>
                      Revoke
                    </button>
                  {/if}
                {/if}
              </div>
            </div>

            <!-- URL row -->
            <div class="link-url-row">
              <code class="link-url">{link.share_url}</code>
            </div>

            <!-- Stats row -->
            <div class="link-stats">
              <div class="stat-item">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.1" />
                  <path
                    d="M6 3v3l2 1.5"
                    stroke="currentColor"
                    stroke-width="1.1"
                    stroke-linecap="round"
                  />
                </svg>
                <span class={isExpired(link.expires_at) ? "stat-expired" : ""}>
                  {relTime(link.expires_at)}
                </span>
              </div>

              <div class="stat-divider"></div>

              <div class="stat-item">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <circle cx="4.5" cy="4" r="2" stroke="currentColor" stroke-width="1.1" />
                  <path
                    d="M0.5 10.5a4 4 0 0 1 8 0"
                    stroke="currentColor"
                    stroke-width="1.1"
                    stroke-linecap="round"
                  />
                </svg>
                <span>
                  {link.use_count}
                  {link.use_count === 1 ? "use" : "uses"}
                  {#if link.max_uses}
                    <span class="stat-max">/ {link.max_uses} max</span>
                  {/if}
                </span>
              </div>

              <!-- Usage bar if capped -->
              {#if link.max_uses}
                {@const pct = usagePercent(link)}
                <div class="usage-bar-wrap">
                  <div class="usage-bar">
                    <div
                      class="usage-bar__fill {pct && pct >= 90
                        ? 'usage-bar__fill--danger'
                        : pct && pct >= 60
                          ? 'usage-bar__fill--warn'
                          : ''}"
                      style="width: {pct}%"
                    ></div>
                  </div>
                  <span class="usage-pct">{pct}%</span>
                </div>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Security note -->
  <div class="security-note">
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path
        d="M7 1.5L2 4v3.5c0 2.7 2.2 5.2 5 5.8 2.8-.7 5-3.1 5-5.8V4L7 1.5z"
        stroke="var(--text-muted)"
        stroke-width="1.2"
        stroke-linejoin="round"
      />
    </svg>
    <p>
      Share links give viewer-only access. If a link is compromised, revoke it immediately. Revoked
      links stop working for everyone instantly.
    </p>
  </div>
</div>

<style>
  .page {
    max-width: 760px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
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
    max-width: 46ch;
    line-height: 1.55;
  }

  .btn-create {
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
    white-space: nowrap;
    transition: background var(--duration-fast);
    flex-shrink: 0;
  }

  .btn-create:hover {
    background: var(--brand-hover);
  }

  .role-notice {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .role-notice svg {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .role-notice p {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* Create card */
  .create-card {
    border: 1px solid var(--brand-border);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
    border-radius: var(--radius-lg);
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

  .close-btn {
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

  .close-btn:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .create-card__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .fields-row {
    display: grid;
    grid-template-columns: 1fr auto auto;
    gap: 1rem;
    align-items: start;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .field--wide {
    grid-column: 1;
  }

  .field-label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .req {
    color: var(--error);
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
    white-space: nowrap;
  }

  .field-select:focus {
    border-color: var(--brand);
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
    line-height: 1.45;
  }

  .preview-notice {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 0.875rem;
    background: var(--info-subtle);
    border: 1px solid var(--info-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .preview-notice svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .preview-notice strong {
    color: var(--text-primary);
  }

  .create-card__footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 1rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .btn-cancel {
    padding: 0.4375rem 0.875rem;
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
  }

  .btn-save:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-save:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  /* Links section */
  .links-section {
    display: flex;
    flex-direction: column;
  }

  .link-skeleton {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }

  .link-skeleton:first-child {
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    border: 1px solid var(--border);
    border-bottom: none;
  }
  .link-skeleton:last-child {
    border-radius: 0 0 var(--radius-lg) var(--radius-lg);
    border: 1px solid var(--border);
    border-top: none;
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

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4rem 2rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    text-align: center;
  }

  .empty-icon {
    opacity: 0.5;
  }

  .empty-title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 36ch;
    line-height: 1.55;
  }

  /* Links list */
  .links-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .link-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.125rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    transition: border-color var(--duration-fast);
  }

  .link-card:hover {
    border-color: var(--border-strong);
  }
  .link-card--expired {
    opacity: 0.6;
  }

  .link-card__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .link-meta {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  .link-status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
    margin-top: 5px;
  }

  .dot--active {
    background: var(--success);
    box-shadow: 0 0 0 2px var(--success-subtle);
  }
  .dot--expired {
    background: var(--text-muted);
  }

  .link-label-text {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .link-role-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.6875rem;
    font-weight: 500;
    color: var(--text-muted);
    margin: 0;
  }

  .link-actions {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    flex-shrink: 0;
  }

  .copy-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.3125rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
    transition: all var(--duration-fast);
  }

  .copy-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .copy-btn--done {
    color: var(--success);
    border-color: var(--success-border);
    background: var(--success-subtle);
  }

  .revoke-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.3125rem 0.75rem;
    background: none;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
    transition: all var(--duration-fast);
  }

  .revoke-btn:hover {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  .revoke-confirm {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .revoke-yes {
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

  .revoke-no {
    padding: 2px 8px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .link-url-row {
    padding: 0.5rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }

  .link-url {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    word-break: break-all;
    background: none;
    border: none;
    padding: 0;
  }

  .link-stats {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .stat-item {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .stat-expired {
    color: var(--error);
  }
  .stat-max {
    color: var(--text-muted);
  }

  .stat-divider {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--border-strong);
  }

  .usage-bar-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
  }

  .usage-bar {
    width: 80px;
    height: 4px;
    background: var(--border);
    border-radius: 999px;
    overflow: hidden;
  }

  .usage-bar__fill {
    height: 100%;
    background: var(--brand);
    border-radius: 999px;
    transition: width 0.3s ease;
  }

  .usage-bar__fill--warn {
    background: var(--warning);
  }
  .usage-bar__fill--danger {
    background: var(--error);
  }

  .usage-pct {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    white-space: nowrap;
  }

  /* Security note */
  .security-note {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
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

  .spinner-sm {
    width: 13px;
    height: 13px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 640px) {
    .fields-row {
      grid-template-columns: 1fr;
    }
    .link-card__top {
      flex-direction: column;
      gap: 0.75rem;
    }
    .link-actions {
      flex-wrap: wrap;
    }
    .usage-bar-wrap {
      margin-left: 0;
    }
  }
</style>
