<!-- src/routes/(app)/w/[workspaceSlug]/settings/migrations/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import type {
    ConnectionResponse,
    MigrationEnvironmentKind,
    MigrationEnvironmentResponse,
  } from "$lib/api/types";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import BackLink from "$lib/components/ui/BackLink.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import MigrationEnvironmentCreateModal from "$lib/components/migrations/MigrationEnvironmentCreateModal.svelte";
  import MigrationEnvironmentEditModal from "$lib/components/migrations/MigrationEnvironmentEditModal.svelte";
  import MigrationEnvironmentDeleteModal from "$lib/components/migrations/MigrationEnvironmentDeleteModal.svelte";
  import MigrationGovernanceEditor from "$lib/components/migrations/MigrationGovernanceEditor.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const role = $derived(workspace?.role ?? "");
  const canManage = $derived(["owner", "admin"].includes(role));

  // ─── Tabs — each tab is directly linkable ───────────────────────────────
  // Environments and governance swap in place via ?tab=. Promotion is a
  // full sub-route with its own link.

  type TabId = "environments" | "governance";
  const TABS: { id: TabId; label: string; href: string }[] = $derived([
    { id: "environments", label: "Environments", href: `/w/${slug}/settings/migrations` },
    {
      id: "governance",
      label: "Governance",
      href: `/w/${slug}/settings/migrations?tab=governance`,
    },
  ]);
  const promotionHref = $derived(`/w/${slug}/settings/migrations/promotion`);
  const onPromotion = $derived($page.url.pathname === promotionHref);

  let tab = $state<TabId>("environments");

  function readTabFromUrl(): TabId {
    return $page.url.searchParams.get("tab") === "governance" ? "governance" : "environments";
  }

  function selectTab(next: TabId) {
    if (tab === next) return;
    tab = next;
    const url = new URL($page.url);
    if (next === "environments") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    void goto(`${url.pathname}${url.search}`, { replaceState: true, keepFocus: true });
  }

  // ─── Data — backend order is the render order ───────────────────────────
  // GET /environments returns promotion_order then name; mutations refresh
  // from it (create/edit) or splice the confirmed row (delete).

  let loading = $state(true);
  let loadError = $state("");
  let environments = $state<MigrationEnvironmentResponse[]>([]);
  let connections = $state<ConnectionResponse[]>([]);

  const connectionNameById = $derived(Object.fromEntries(connections.map((c) => [c.id, c.name])));

  function kindLabel(kind: MigrationEnvironmentKind): string {
    return kind.charAt(0).toUpperCase() + kind.slice(1);
  }

  // ─── Modal state ────────────────────────────────────────────────────────

  let createModalOpen = $state(false);
  let editModalTarget: MigrationEnvironmentResponse | null = $state(null);
  let deleteModalTarget: MigrationEnvironmentResponse | null = $state(null);

  // ─── Governance tab — connection picker, nothing selected by default ───

  let selectedConnId = $state("");
  let pendingConnectionPreselect = $state<string | null>(null);
  const selectedConn = $derived(connections.find((c) => c.id === selectedConnId));
  const selectedConnReadOnly = $derived(
    selectedConn?.capabilities?.privileges?.is_read_only === true
  );

  // Environment scope seed for a freshly-mounted editor — set when an
  // environment is created from inside the governance tab so the new
  // environment is scoped immediately.
  let govEnvId = $state<string | null>(null);

  async function load() {
    loading = true;
    loadError = "";
    try {
      const [envs, conns] = await Promise.all([
        api.engine.migrations.listEnvironments(),
        api.engine.connections.list({ limit: 100 }),
      ]);
      if (!envs.ok) {
        loadError = envs.error.error ?? "Couldn't load environments.";
        return;
      }
      environments = [...(envs.data.items ?? [])];
      if (conns.ok) connections = conns.data.items ?? [];
      if (selectedConnId && !connections.some((c) => c.id === selectedConnId)) {
        selectedConnId = "";
      }
    } catch {
      loadError = "Couldn't load environments. Check your connection.";
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    tab = readTabFromUrl();
    // Deep links (e.g. the apply-window blocker on the timeline) can
    // preselect a connection: ?tab=governance&connection={id}. Read it
    // immediately so a slow environments fetch can't lose it.
    const preselect = $page.url.searchParams.get("connection");
    if (preselect) pendingConnectionPreselect = preselect;
    void load();
  });

  // Apply the pending preselect once connections arrive (covers both the
  // initial load and client-side re-navigation while mounted).
  $effect(() => {
    if (pendingConnectionPreselect && connections.length > 0) {
      if (connections.some((c) => c.id === pendingConnectionPreselect)) {
        selectedConnId = pendingConnectionPreselect;
      }
      pendingConnectionPreselect = null;
    }
  });

  function handleEnvCreated(env: MigrationEnvironmentResponse) {
    createModalOpen = false;
    toast.success("Environment created", `“${env.name}” is ready for promotions.`);
    void load();
    // When created from the governance tab, scope the editor to it on mount.
    if (tab === "governance" && selectedConnId && env.connection_id === selectedConnId) {
      govEnvId = env.id;
    }
  }

  function handleEnvEdited() {
    editModalTarget = null;
    toast.success("Environment updated");
    void load();
  }

  function handleEnvDeleted(environmentId: string) {
    environments = environments.filter((e) => e.id !== environmentId);
    deleteModalTarget = null;
    toast.success("Environment deleted", "Promotions fall back cleanly.");
  }

  function handleEnvNotFound(environmentId: string) {
    // Peer removed the environment — drop it locally.
    environments = environments.filter((e) => e.id !== environmentId);
    editModalTarget = null;
    deleteModalTarget = null;
  }
</script>

<svelte:head>
  <title>Migrations — {workspace?.name ?? "Workspace"} settings</title>
</svelte:head>

<div class="settings-page">
  <BackLink href="/w/{slug}/settings" label="Settings" />

  <div class="page-head">
    <div>
      <h1 class="page-title">Migrations</h1>
      <p class="page-desc">Promotion environments and per-connection governance.</p>
    </div>
    {#if canManage && tab === "environments" && !loading && !loadError}
      <button type="button" class="btn-primary" onclick={() => (createModalOpen = true)}>
        New environment
      </button>
    {/if}
  </div>

  <nav class="tabs" aria-label="Migration settings">
    {#each TABS as t (t.id)}
      <a
        href={t.href}
        class="tab {tab === t.id ? 'tab--active' : ''}"
        aria-current={tab === t.id ? "page" : undefined}
        onclick={(e) => {
          e.preventDefault();
          selectTab(t.id);
        }}
      >
        {t.label}
      </a>
    {/each}
    <a
      href={promotionHref}
      class="tab {onPromotion ? 'tab--active' : ''}"
      aria-current={onPromotion ? "page" : undefined}
    >
      Promotion
    </a>
  </nav>

  {#if !canManage}
    <p class="role-note">You're viewing as {role || "member"} — managing needs admin.</p>
  {/if}

  {#if loading}
    <div class="shimmer-list" aria-label="Loading">
      {#each { length: 3 } as _, i (i)}
        <div class="shimmer-card">
          <div class="shimmer-lines">
            <div class="shimmer" style="width: 30%"></div>
            <div class="shimmer" style="width: 65%"></div>
          </div>
        </div>
      {/each}
    </div>
  {:else if loadError}
    <div class="notice-card" aria-label="Failed to load">
      <p class="notice-title">Couldn't load migration settings</p>
      <p class="notice-text">{loadError}</p>
      <button type="button" class="btn-ghost" onclick={load}>Try again</button>
    </div>
  {:else if tab === "environments"}
    {#if environments.length === 0}
      <div class="notice-card" aria-label="No environments">
        {#if connections.length === 0}
          <p class="notice-title">No connections yet</p>
          <p class="notice-text">
            Environments live on connections — add one first, then come back to model your pipeline.
          </p>
        {:else}
          <p class="notice-title">No environments yet</p>
          <p class="notice-text">
            Model your promotion pipeline — staging, production, and the like. Lower order promotes
            first.
          </p>
          {#if canManage}
            <button type="button" class="btn-primary" onclick={() => (createModalOpen = true)}>
              New environment
            </button>
          {/if}
        {/if}
      </div>
    {:else}
      <ul class="env-list">
        {#each environments as env (env.id)}
          <li class="env-row">
            <div class="env-row__head">
              <span class="env-row__name">{env.name}</span>
              <span class="env-pill" data-kind={env.kind}>{kindLabel(env.kind)}</span>
              <span class="env-pill env-pill--muted">Order {env.promotion_order}</span>
            </div>
            <div class="env-row__meta">
              <span>{connectionNameById[env.connection_id] ?? "Unknown connection"}</span>
              {#if env.requires_approval}<span class="env-flag">Approval required</span>{/if}
              {#if env.requires_backup}<span class="env-flag">Backup required</span>{/if}
            </div>
            {#if canManage}
              <div class="env-row__actions">
                <button type="button" class="env-action" onclick={() => (editModalTarget = env)}>
                  Edit
                </button>
                <button
                  type="button"
                  class="env-action env-action--danger"
                  onclick={() => (deleteModalTarget = env)}
                >
                  Delete
                </button>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  {:else}
    <div class="gov-bar">
      <div class="form-field form-field--inline">
        <label for="gov-conn" class="field-label">Connection</label>
        <select id="gov-conn" bind:value={selectedConnId} class="field-input">
          <option value="">Select a connection…</option>
          {#each connections as c (c.id)}
            <option value={c.id}>{c.name}</option>
          {/each}
        </select>
      </div>
    </div>
    {#if connections.length === 0}
      <div class="notice-card" aria-label="No connections">
        <p class="notice-title">No connections yet</p>
        <p class="notice-text">Governance lives on connections — add one first.</p>
      </div>
    {:else if !selectedConnId}
      <div class="notice-card" aria-label="No connection selected">
        <p class="notice-title">Pick a connection</p>
        <p class="notice-text">
          Choose a connection above to view and edit its approval policy, apply windows, and
          environment overrides.
        </p>
      </div>
    {:else}
      {#key `${selectedConnId}:${govEnvId ?? ""}`}
        <MigrationGovernanceEditor
          connectionId={selectedConnId}
          connectionName={selectedConn?.name ?? ""}
          initialEnvironmentId={govEnvId}
          readOnly={!canManage || selectedConnReadOnly}
          timelineHref={null}
          syncEnvironmentToUrl={false}
          environmentChoices={environments.filter((e) => e.connection_id === selectedConnId)}
          onCreateEnvironment={() => (createModalOpen = true)}
        />
      {/key}
    {/if}
  {/if}
</div>

{#if createModalOpen}
  <MigrationEnvironmentCreateModal
    {connections}
    fetch={async (body, signal) => {
      const result = await api.engine.migrations.createEnvironment(body);
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      return result;
    }}
    classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
    onSuccess={handleEnvCreated}
    onClose={() => (createModalOpen = false)}
  />
{/if}

{#if editModalTarget}
  {@const target = editModalTarget}
  {#key target.id}
    <MigrationEnvironmentEditModal
      environment={target}
      {connections}
      fetch={async (id, body, signal) => {
        const result = await api.engine.migrations.updateEnvironment(id, body);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={handleEnvEdited}
      onNotFound={handleEnvNotFound}
      onClose={() => (editModalTarget = null)}
    />
  {/key}
{/if}

{#if deleteModalTarget}
  {@const target = deleteModalTarget}
  {#key target.id}
    <MigrationEnvironmentDeleteModal
      environment={target}
      {connections}
      fetch={async (id, signal) => {
        const result = await api.engine.migrations.deleteEnvironment(id, null, signal);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={handleEnvDeleted}
      onNotFound={handleEnvNotFound}
      onClose={() => (deleteModalTarget = null)}
    />
  {/key}
{/if}

<style>
  .settings-page {
    max-width: 760px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
  }

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.25rem;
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
    max-width: 60ch;
    line-height: 1.5;
  }

  .tabs {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
    margin-bottom: 1.5rem;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .tab {
    display: inline-flex;
    align-items: center;
    padding: 0.4375rem 0.75rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    border-radius: var(--radius-md);
    transition:
      color var(--duration-fast),
      background var(--duration-fast);
  }

  .tab:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .tab--active {
    color: var(--brand);
    background: var(--brand-subtle);
  }

  .role-note {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0 0 1rem;
  }

  .gov-bar {
    display: flex;
    align-items: flex-end;
    gap: 1rem;
    margin-bottom: 1.25rem;
    flex-wrap: wrap;
  }

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .form-field--inline {
    min-width: 220px;
  }

  .field-label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field-input {
    padding: 0.5625rem 0.75rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    width: 100%;
    box-sizing: border-box;
  }

  .field-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .env-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .env-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.375rem;
  }

  .env-row {
    display: grid;
    gap: 0.25rem;
    padding: 0.5rem 0.625rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
  }

  .env-row__head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .env-row__name {
    font-weight: 600;
    color: var(--text-primary);
    font-size: 0.875rem;
  }

  .env-row__meta {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .env-pill {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }

  .env-pill--muted {
    opacity: 0.75;
  }

  .env-pill[data-kind="production"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
  }

  .env-pill[data-kind="staging"] {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .env-flag {
    display: inline-flex;
    padding: 1px 6px;
    border-radius: 4px;
    background: color-mix(in oklab, var(--warning) 10%, transparent);
    color: var(--warning);
    font-size: 0.6875rem;
    border: 1px solid color-mix(in oklab, var(--warning) 30%, transparent);
  }

  .env-row__actions {
    display: flex;
    gap: 0.25rem;
    justify-content: flex-end;
  }

  .env-action {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 3px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    cursor: pointer;
  }

  .env-action:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .env-action--danger:hover:not(:disabled) {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.5625rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .btn-primary:hover:not(:disabled) {
    background: var(--brand-hover);
  }

  .btn-primary:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .btn-ghost {
    padding: 0.5625rem 1.25rem;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    white-space: nowrap;
  }

  .btn-ghost:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-ghost:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .notice-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    text-align: center;
    padding: 3rem 2rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .notice-title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .notice-text {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0 0 0.5rem;
    max-width: 52ch;
    line-height: 1.5;
  }

  .shimmer-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .shimmer-card {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    padding: 1rem 1.125rem;
  }

  .shimmer-lines {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .shimmer {
    height: 12px;
    border-radius: 6px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.4s ease-in-out infinite;
  }

  @keyframes shimmer {
    to {
      background-position: -200% 0;
    }
  }

  @media (max-width: 640px) {
    .page-head {
      flex-direction: column;
    }

    .notice-card {
      padding: 2rem 1.25rem;
    }
  }
</style>
