<!-- src/routes/(app)/workspaces/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import {
    enterWorkspace,
    prepareWorkspaceEntry,
    workspaceEntryFailureMessage,
  } from "$lib/utils/workspace-entry";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  interface Workspace {
    id: string;
    name: string;
    slug: string;
    subdomain: string | null;
    billing_tier: string;
    role?: string;
    created_at?: string;
  }

  let workspaces = $state<Workspace[]>([]);
  let loading = $state(true);
  let deleting = $state<string | null>(null);
  let entering = $state<string | null>(null);
  let confirmDelete = $state<string | null>(null);

  const user = $derived($page.data?.user);

  async function load() {
    loading = true;
    try {
      if (!user) {
        toast.error("Please log in to continue");
        goto("/login");
        return;
      }
      const accountSession = await refreshAccountSession();
      if (!accountSession.ok) {
        toast.error(accountSession.message);
        if (
          accountSession.reason === "missing_refresh_token" ||
          accountSession.reason === "session_invalid" ||
          accountSession.reason === "invalid_token_type" ||
          accountSession.reason === "validation"
        ) {
          goto("/login");
        }
        return;
      }

      const result = await api.iam.teams.listWorkspaces(accountSession.accessToken);
      if (result.ok) {
        workspaces = result.data.workspaces ?? [];
      } else {
        toast.error(result.error.error ?? "Couldn't load workspaces");
      }
    } catch {
      toast.error("Couldn't load workspaces");
    } finally {
      loading = false;
    }
  }

  async function openWorkspace(ws: Workspace) {
    if (entering || deleting) return;
    entering = ws.id;
    try {
      const result = await enterWorkspace({ id: ws.id, slug: ws.slug });
      if (!result.ok) {
        toast.error("Couldn't open workspace", workspaceEntryFailureMessage(result));
      }
    } finally {
      entering = null;
    }
  }

  async function deleteWorkspace(id: string) {
    const targetWorkspace = workspaces.find((workspace) => workspace.id === id);
    if (!targetWorkspace) {
      toast.error("Choose a valid workspace before deleting it.");
      return;
    }

    deleting = id;
    try {
      const entry = await prepareWorkspaceEntry({
        id: targetWorkspace.id,
        slug: targetWorkspace.slug,
      });
      if (!entry.ok) {
        toast.error("Couldn't prepare workspace deletion", workspaceEntryFailureMessage(entry));
        return;
      }

      const result = await api.iam.teams.deleteWorkspace(id, entry.refresh.accessToken);
      if (result.ok) {
        workspaces = workspaces.filter((w) => w.id !== id);
        toast.success("Workspace deleted");
        confirmDelete = null;
      } else {
        toast.error(result.error.error ?? "Couldn't delete workspace");
      }
    } catch {
      toast.error("Network error");
    } finally {
      deleting = null;
    }
  }

  const tierColors: Record<string, string> = {
    explorer: "var(--text-muted)",
    builder: "var(--success)",
    team: "var(--brand)",
    mega_team: "var(--pulse)",
    enterprise: "var(--warning)",
  };

  const roleIcon: Record<string, string> = {
    owner: "👑",
    admin: "🛡️",
    editor: "✏️",
    viewer: "👁️",
  };

  function relTime(iso: string) {
    const diff = Date.now() - new Date(iso).getTime();
    const days = Math.floor(diff / 86400000);
    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days < 30) return `${days}d ago`;
    return new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric" });
  }

  onMount(load);
</script>

<svelte:head>
  <title>Workspaces — Calyphant</title>
</svelte:head>

<div class="ws-page">
  <div class="ws-page__head">
    <div>
      <h1 class="ws-page__title">
        Workspaces{user?.name ? ` for ${user.name.split(" ")[0]}` : ""}
      </h1>
      <p class="ws-page__sub">
        Each workspace holds your database connections, team, and settings. Pick one to dive in.
      </p>
    </div>
    <a href="/workspaces/new" class="btn-create">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path d="M7 2v10M2 7h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      </svg>
      New workspace
    </a>
  </div>

  {#if loading}
    <div class="ws-grid">
      {#each { length: 3 } as _, i (i)}
        <div class="ws-card ws-card--skeleton">
          <div class="skeleton" style="width: 48px; height: 48px; border-radius: 12px;"></div>
          <div style="flex: 1; display: flex; flex-direction: column; gap: 8px;">
            <div class="skeleton" style="width: 60%; height: 14px; border-radius: 4px;"></div>
            <div class="skeleton" style="width: 35%; height: 11px; border-radius: 4px;"></div>
          </div>
        </div>
      {/each}
    </div>
  {:else if workspaces.length === 0}
    <div class="ws-empty">
      <div class="ws-empty__icon">
        <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
          <rect
            x="4"
            y="4"
            width="14"
            height="14"
            rx="3"
            stroke="var(--border-strong)"
            stroke-width="1.5"
          />
          <rect
            x="22"
            y="4"
            width="14"
            height="14"
            rx="3"
            stroke="var(--border-strong)"
            stroke-width="1.5"
          />
          <rect
            x="4"
            y="22"
            width="14"
            height="14"
            rx="3"
            stroke="var(--border-strong)"
            stroke-width="1.5"
          />
          <rect
            x="22"
            y="22"
            width="14"
            height="14"
            rx="3"
            stroke="var(--border-strong)"
            stroke-width="1.5"
          />
        </svg>
      </div>
      <h2 class="ws-empty__title">No workspaces yet</h2>
      <p class="ws-empty__sub">
        Create your first workspace to start connecting databases and working with your team.
      </p>
      <a href="/workspaces/new" class="btn-create">Create your first workspace</a>
    </div>
  {:else}
    <div class="ws-grid">
      {#each workspaces as ws (ws.id)}
        <div class="ws-card" class:ws-card--confirm={confirmDelete === ws.id}>
          {#if confirmDelete === ws.id}
            <div class="ws-card__confirm">
              <p class="ws-card__confirm-msg">
                Delete <strong>{ws.name}</strong>? This removes all connections, migrations, and
                backups inside it. Can't be undone.
              </p>
              <div class="ws-card__confirm-actions">
                <button
                  class="btn-danger-sm"
                  onclick={() => deleteWorkspace(ws.id)}
                  disabled={deleting === ws.id}
                >
                  {deleting === ws.id ? "Deleting…" : "Yes, delete"}
                </button>
                <button class="btn-cancel-sm" onclick={() => (confirmDelete = null)}>Cancel</button>
              </div>
            </div>
          {:else}
            <button
              type="button"
              class="ws-card__link"
              onclick={() => openWorkspace(ws)}
              disabled={entering === ws.id}
              aria-busy={entering === ws.id}
            >
              <div
                class="ws-card__icon"
                style="background: {tierColors[ws.billing_tier] ??
                  'var(--brand)'}20; border-color: {tierColors[ws.billing_tier] ??
                  'var(--brand)'}40;"
              >
                <span
                  class="ws-card__initial"
                  style="color: {tierColors[ws.billing_tier] ?? 'var(--brand)'}"
                >
                  {entering === ws.id ? "…" : ws.name[0].toUpperCase()}
                </span>
              </div>
              <div class="ws-card__body">
                <div class="ws-card__name-row">
                  <h2 class="ws-card__name">{ws.name}</h2>
                  <span class="ws-card__role"
                    >{roleIcon[ws.role ?? ""] ?? ""} {ws.role ?? "member"}</span
                  >
                </div>
                <p class="ws-card__meta">
                  <span
                    class="ws-tier"
                    style="color: {tierColors[ws.billing_tier] ?? 'var(--text-muted)'}"
                  >
                    {ws.billing_tier.replace("_", " ")}
                  </span>
                  <span class="dot">·</span>
                  <span>Created {ws.created_at ? relTime(ws.created_at) : "—"}</span>
                </p>
              </div>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" class="ws-card__arrow">
                <path
                  d="M4 8h8M8 4l4 4-4 4"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>

            {#if ws.role === "owner" || ws.role === "admin"}
              <button
                class="ws-card__delete"
                onclick={(e) => {
                  e.preventDefault();
                  confirmDelete = ws.id;
                }}
                title="Delete workspace"
                aria-label="Delete workspace"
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
          {/if}
        </div>
      {/each}

      <!-- Always show "create" card -->
      <a href="/workspaces/new" class="ws-card ws-card--new">
        <div class="ws-card__new-icon">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <path
              d="M10 4v12M4 10h12"
              stroke="var(--brand)"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <span class="ws-card__new-label">New workspace</span>
      </a>
    </div>
  {/if}
</div>

<style>
  .ws-page {
    max-width: 900px;
    margin: 0 auto;
    padding: 2.5rem 1.5rem 4rem;
  }

  .ws-page__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 2rem;
    flex-wrap: wrap;
  }

  .ws-page__title {
    font-family: var(--font-mono);
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.025em;
    margin: 0 0 0.25rem;
  }

  .ws-page__sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    max-width: 44ch;
    line-height: 1.5;
  }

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
    text-decoration: none;
    white-space: nowrap;
    transition: background var(--duration-fast);
    flex-shrink: 0;
  }

  .btn-create:hover {
    background: var(--brand-hover);
  }

  .ws-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 0.875rem;
  }

  .ws-card {
    position: relative;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    transition:
      border-color var(--duration-fast),
      box-shadow var(--duration-fast);
  }

  .ws-card:not(.ws-card--new):not(.ws-card--skeleton):not(.ws-card--confirm):hover {
    border-color: var(--border-strong);
    box-shadow: var(--shadow-md);
  }

  .ws-card--skeleton {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.25rem;
  }

  .ws-card--confirm {
    border-color: var(--error-border);
    background: color-mix(in oklab, var(--error) 4%, var(--surface));
  }

  .ws-card__link {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.25rem;
    width: 100%;
    border: 0;
    text-align: left;
    text-decoration: none;
    color: inherit;
    background: transparent;
    cursor: pointer;
  }

  .ws-card__link:disabled {
    cursor: wait;
    opacity: 0.72;
  }

  .ws-card__icon {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    border: 1px solid;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .ws-card__initial {
    font-family: var(--font-mono);
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1;
  }

  .ws-card__body {
    flex: 1;
    min-width: 0;
  }

  .ws-card__name-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 4px;
  }

  .ws-card__name {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ws-card__role {
    font-size: 0.6875rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 6px;
    border-radius: 999px;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .ws-card__meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .ws-tier {
    text-transform: capitalize;
    font-weight: 500;
  }

  .dot {
    opacity: 0.4;
  }

  .ws-card__arrow {
    color: var(--text-muted);
    opacity: 0;
    transition:
      opacity var(--duration-fast),
      transform var(--duration-fast);
    flex-shrink: 0;
  }

  .ws-card:hover .ws-card__arrow {
    opacity: 1;
    transform: translateX(2px);
  }

  .ws-card__delete {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    background: none;
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    opacity: 0;
    transition:
      opacity var(--duration-fast),
      background var(--duration-fast),
      color var(--duration-fast);
  }

  .ws-card:hover .ws-card__delete {
    opacity: 1;
  }
  .ws-card__delete:hover {
    background: var(--error-subtle);
    color: var(--error);
  }

  .ws-card__confirm {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .ws-card__confirm-msg {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .ws-card__confirm-msg strong {
    color: var(--text-primary);
  }

  .ws-card__confirm-actions {
    display: flex;
    gap: 6px;
  }

  .btn-danger-sm {
    padding: 0.375rem 0.875rem;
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

  .btn-danger-sm:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .btn-cancel-sm {
    padding: 0.375rem 0.875rem;
    background: transparent;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .ws-card--new {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    min-height: 96px;
    padding: 1.5rem;
    text-decoration: none;
    border-style: dashed;
    border-color: var(--border);
    background: transparent;
    transition:
      border-color var(--duration-fast),
      background var(--duration-fast);
  }

  .ws-card--new:hover {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }

  .ws-card__new-icon {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .ws-card__new-label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--brand);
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

  .ws-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 5rem 2rem;
    text-align: center;
  }

  .ws-empty__icon {
    opacity: 0.35;
  }

  .ws-empty__title {
    font-size: 1.125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .ws-empty__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 32ch;
    line-height: 1.55;
  }
</style>
