<!-- src/routes/(app)/w/[workspaceSlug]/settings/migrations/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import type {
    ConnectionResponse,
    MigrationEnvironmentKind,
    MigrationEnvironmentResponse,
  } from "$lib/api/types";
  import { detailCode } from "$lib/api/errors";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import MigrationGovernanceEditor from "$lib/components/migrations/MigrationGovernanceEditor.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const role = $derived(workspace?.role ?? "");
  const canManage = $derived(["owner", "admin"].includes(role));

  let loading = $state(true);
  let loadError = $state("");
  let environments = $state<MigrationEnvironmentResponse[]>([]);
  let connections = $state<ConnectionResponse[]>([]);

  const connectionNameById = $derived(Object.fromEntries(connections.map((c) => [c.id, c.name])));

  // Connection governance picker — defaults to the first connection.
  let selectedConnId = $state("");
  const selectedConn = $derived(connections.find((c) => c.id === selectedConnId));
  const selectedConnReadOnly = $derived(
    selectedConn?.capabilities?.privileges?.is_read_only === true
  );

  // Create form
  let showCreate = $state(false);
  let newConnId = $state("");
  let newName = $state("");
  let newKind = $state<MigrationEnvironmentKind>("custom");
  let newOrder = $state(0);
  let newApproval = $state(true);
  let newBackup = $state(false);
  let creating = $state(false);
  let createError = $state("");

  // Inline edit (one row at a time)
  let editingId = $state<string | null>(null);
  let editName = $state("");
  let editKind = $state<MigrationEnvironmentKind>("custom");
  let editOrder = $state(0);
  let editApproval = $state(true);
  let editBackup = $state(false);
  let savingEdit = $state(false);
  let editError = $state("");

  const KINDS: MigrationEnvironmentKind[] = ["development", "staging", "production", "custom"];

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
      environments = [...(envs.data.items ?? [])].sort(
        (a, b) => a.promotion_order - b.promotion_order || a.name.localeCompare(b.name)
      );
      if (conns.ok) connections = conns.data.items ?? [];
      if (!newConnId && connections.length > 0) newConnId = connections[0].id;
      if (!selectedConnId && connections.length > 0) selectedConnId = connections[0].id;
    } catch {
      loadError = "Couldn't load environments. Check your connection.";
    } finally {
      loading = false;
    }
  }

  onMount(load);

  function failureMessage(status: number, code: string | null, fallback: string): string {
    if (status === 403) return "Your role can't manage environments — ask an admin.";
    if (status === 404) return "That connection or environment no longer exists.";
    if (status === 409) return "An environment with that name already exists.";
    if (status === 422) return code ? `Invalid value (${code}).` : "Check the highlighted fields.";
    return fallback;
  }

  async function create() {
    createError = "";
    const name = newName.trim();
    if (!newConnId) {
      createError = "Pick the connection this environment belongs to.";
      return;
    }
    if (!name || name.length > 80) {
      createError = "Name needs 1–80 characters.";
      return;
    }
    if (!Number.isInteger(newOrder) || newOrder < 0 || newOrder > 10000) {
      createError = "Order must be a whole number from 0 to 10000.";
      return;
    }
    creating = true;
    try {
      const result = await api.engine.migrations.createEnvironment({
        connection_id: newConnId,
        name,
        kind: newKind,
        promotion_order: newOrder,
        requires_approval: newApproval,
        requires_backup: newBackup,
      });
      if (!result.ok) {
        createError = failureMessage(
          result.error.status,
          detailCode(result.error.detail),
          result.error.error ?? "Couldn't create the environment."
        );
        return;
      }
      environments = [...environments, result.data].sort(
        (a, b) => a.promotion_order - b.promotion_order || a.name.localeCompare(b.name)
      );
      showCreate = false;
      newName = "";
      newKind = "custom";
      newOrder = 0;
      newApproval = true;
      newBackup = false;
      toast.success("Environment created", `“${result.data.name}” is ready for promotions.`);
    } catch {
      createError = "Network error. Check your connection.";
    } finally {
      creating = false;
    }
  }

  function startEdit(env: MigrationEnvironmentResponse) {
    editingId = env.id;
    editName = env.name;
    editKind = env.kind;
    editOrder = env.promotion_order;
    editApproval = env.requires_approval;
    editBackup = env.requires_backup;
    editError = "";
  }

  async function saveEdit(env: MigrationEnvironmentResponse) {
    editError = "";
    const patch: Record<string, unknown> = {};
    const name = editName.trim();
    if (name && name !== env.name) patch.name = name;
    if (name.length === 0 || name.length > 80) {
      editError = "Name needs 1–80 characters.";
      return;
    }
    if (editKind !== env.kind) patch.kind = editKind;
    if (editOrder !== env.promotion_order) {
      if (!Number.isInteger(editOrder) || editOrder < 0 || editOrder > 10000) {
        editError = "Order must be a whole number from 0 to 10000.";
        return;
      }
      patch.promotion_order = editOrder;
    }
    if (editApproval !== env.requires_approval) patch.requires_approval = editApproval;
    if (editBackup !== env.requires_backup) patch.requires_backup = editBackup;
    if (Object.keys(patch).length === 0) {
      editingId = null;
      return;
    }
    savingEdit = true;
    try {
      const result = await api.engine.migrations.updateEnvironment(env.id, patch);
      if (!result.ok) {
        if (result.error.status === 404) {
          environments = environments.filter((e) => e.id !== env.id);
          editingId = null;
          toast.error("Environment gone", "It was deleted by someone else.");
          return;
        }
        editError = failureMessage(
          result.error.status,
          detailCode(result.error.detail),
          result.error.error ?? "Couldn't save the environment."
        );
        return;
      }
      environments = environments
        .map((e) => (e.id === env.id ? result.data : e))
        .sort((a, b) => a.promotion_order - b.promotion_order || a.name.localeCompare(b.name));
      editingId = null;
      toast.success("Environment updated");
    } catch {
      editError = "Network error. Check your connection.";
    } finally {
      savingEdit = false;
    }
  }
</script>

<svelte:head>
  <title>Migrations — {workspace?.name ?? "Workspace"} settings</title>
</svelte:head>

<div class="settings-header">
  <div>
    <h1 class="settings-title">Migrations</h1>
    <p class="settings-desc">
      Connection governance and promotion environments for this workspace.
    </p>
  </div>
</div>

{#if !canManage}
  <p class="role-note">You're viewing as {role || "member"} — managing needs admin.</p>
{/if}

{#if loading}
  <div class="skeleton-list">
    {#each { length: 3 } as _, i (i)}
      <div class="skeleton" style="height: 72px; border-radius: var(--radius-lg);"></div>
    {/each}
  </div>
{:else if loadError}
  <div class="empty-state">
    <p class="empty-state__title">Couldn't load migration settings</p>
    <p class="empty-state__text">{loadError}</p>
    <button type="button" class="btn-outline-sm" onclick={load}>Try again</button>
  </div>
{:else}
  {#if connections.length > 0}
    <section class="gov-section" aria-label="Connection governance">
      <div class="gov-section__head">
        <div>
          <h2 class="gov-section__title">Connection governance</h2>
          <p class="gov-section__desc">
            Approval policies and apply windows, edited in place per connection.
          </p>
        </div>
        <div class="form-field form-field--inline">
          <label for="gov-conn" class="field-label">Connection</label>
          <select id="gov-conn" bind:value={selectedConnId} class="field-input">
            {#each connections as c (c.id)}
              <option value={c.id}>{c.name}</option>
            {/each}
          </select>
        </div>
      </div>
      {#if selectedConnId}
        {#key selectedConnId}
          <MigrationGovernanceEditor
            connectionId={selectedConnId}
            connectionName={selectedConn?.name ?? ""}
            readOnly={!canManage || selectedConnReadOnly}
            timelineHref={null}
            syncEnvironmentToUrl={false}
          />
        {/key}
      {/if}
    </section>
  {:else}
    <div class="empty-state">
      <p class="empty-state__title">No connections yet</p>
      <p class="empty-state__text">
        Governance lives on connections — add one first, then come back here.
      </p>
    </div>
  {/if}

  <section class="env-section" aria-label="Promotion environments">
    <div class="settings-header">
      <div>
        <h2 class="settings-title settings-title--sm">Promotion environments</h2>
        <p class="settings-desc">Pipeline stages promotions can target.</p>
      </div>
      {#if canManage && !showCreate}
        <button type="button" class="btn-create" onclick={() => (showCreate = true)}>
          New environment
        </button>
      {/if}
    </div>
    {#if showCreate}
      <div class="env-form animate-fade-in">
        <h2 class="env-form__title">New environment</h2>
        <div class="form-grid">
          <div class="form-field">
            <label for="env-conn" class="field-label">Connection</label>
            <select id="env-conn" bind:value={newConnId} class="field-input">
              {#if connections.length === 0}
                <option value="">No connections yet</option>
              {:else}
                {#each connections as c (c.id)}
                  <option value={c.id}>{c.name}</option>
                {/each}
              {/if}
            </select>
          </div>
          <div class="form-field">
            <label for="env-name" class="field-label">Name</label>
            <input
              id="env-name"
              type="text"
              bind:value={newName}
              maxlength="80"
              placeholder="Staging"
              class="field-input"
            />
          </div>
          <div class="form-field">
            <label for="env-kind" class="field-label">Kind</label>
            <select id="env-kind" bind:value={newKind} class="field-input">
              {#each KINDS as k (k)}
                <option value={k}>{k}</option>
              {/each}
            </select>
          </div>
          <div class="form-field">
            <label for="env-order" class="field-label">Promotion order</label>
            <input
              id="env-order"
              type="number"
              bind:value={newOrder}
              min="0"
              max="10000"
              step="1"
              class="field-input"
            />
          </div>
        </div>
        <div class="check-row">
          <label class="check">
            <input type="checkbox" bind:checked={newApproval} />
            Requires approval
          </label>
          <label class="check">
            <input type="checkbox" bind:checked={newBackup} />
            Requires backup
          </label>
        </div>
        {#if createError}<p class="field-error">{createError}</p>{/if}
        <div class="env-form__actions">
          <button
            type="button"
            class="btn-ghost-sm"
            onclick={() => {
              showCreate = false;
              createError = "";
            }}
          >
            Cancel
          </button>
          <button type="button" class="btn-save" onclick={create} disabled={creating}>
            {#if creating}<span class="spinner"></span>{/if}
            {creating ? "Creating…" : "Create environment"}
          </button>
        </div>
      </div>
    {/if}

    {#if connections.length === 0 && !showCreate && environments.length === 0}
      <div class="empty-state">
        <p class="empty-state__title">No environments yet</p>
        <p class="empty-state__text">
          Environments model your promotion pipeline — staging, production, and the like.
        </p>
      </div>
    {:else}
      <div class="env-list">
        {#each environments as env (env.id)}
          <div class="env-card">
            {#if editingId === env.id}
              <div class="form-grid">
                <div class="form-field">
                  <label for="edit-name-{env.id}" class="field-label">Name</label>
                  <input
                    id="edit-name-{env.id}"
                    type="text"
                    bind:value={editName}
                    maxlength="80"
                    class="field-input"
                  />
                </div>
                <div class="form-field">
                  <label for="edit-kind-{env.id}" class="field-label">Kind</label>
                  <select id="edit-kind-{env.id}" bind:value={editKind} class="field-input">
                    {#each KINDS as k (k)}
                      <option value={k}>{k}</option>
                    {/each}
                  </select>
                </div>
                <div class="form-field">
                  <label for="edit-order-{env.id}" class="field-label">Order</label>
                  <input
                    id="edit-order-{env.id}"
                    type="number"
                    bind:value={editOrder}
                    min="0"
                    max="10000"
                    step="1"
                    class="field-input"
                  />
                </div>
              </div>
              <div class="check-row">
                <label class="check">
                  <input type="checkbox" bind:checked={editApproval} />
                  Requires approval
                </label>
                <label class="check">
                  <input type="checkbox" bind:checked={editBackup} />
                  Requires backup
                </label>
              </div>
              {#if editError}<p class="field-error">{editError}</p>{/if}
              <div class="env-form__actions">
                <button
                  type="button"
                  class="btn-ghost-sm"
                  onclick={() => (editingId = null)}
                  disabled={savingEdit}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  class="btn-save"
                  onclick={() => saveEdit(env)}
                  disabled={savingEdit}
                >
                  {#if savingEdit}<span class="spinner"></span>{/if}
                  {savingEdit ? "Saving…" : "Save"}
                </button>
              </div>
            {:else}
              <div class="env-card__main">
                <div>
                  <p class="env-card__name">{env.name}</p>
                  <p class="env-card__meta">
                    <span class="kind-badge">{env.kind}</span>
                    · {connectionNameById[env.connection_id] ?? "Connection"} · order {env.promotion_order}
                  </p>
                  <p class="env-card__flags">
                    {env.requires_approval ? "Approval required" : "No approval"} ·
                    {env.requires_backup ? "Backup required" : "No backup"}
                  </p>
                </div>
                {#if canManage}
                  <button type="button" class="btn-outline-sm" onclick={() => startEdit(env)}>
                    Edit
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </section>
{/if}

<style>
  .settings-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.5rem;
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
    max-width: 60ch;
    line-height: 1.5;
  }
  .btn-create {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.8125rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    white-space: nowrap;
  }
  .btn-create:hover {
    background: var(--brand-hover);
  }
  .role-note {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0 0 1rem;
  }
  .skeleton-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .skeleton {
    background: var(--border);
  }
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 2rem 0;
  }
  .empty-state__title {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }
  .empty-state__text {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    max-width: 52ch;
    line-height: 1.5;
  }
  .env-form {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    padding: 1.25rem;
    margin-bottom: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .env-form__title {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }
  .form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }
  .form-field {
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
  .field-error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }
  .check-row {
    display: flex;
    gap: 1.5rem;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.875rem;
    color: var(--text-primary);
    cursor: pointer;
  }
  .env-form__actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.75rem;
  }
  .btn-ghost-sm {
    padding: 0.5rem 1rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
  }
  .btn-ghost-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn-outline-sm {
    padding: 0.375rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    white-space: nowrap;
  }
  .btn-outline-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn-save {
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
  }
  .btn-save:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-save:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }
  .spinner {
    width: 14px;
    height: 14px;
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
  .env-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .env-card {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    padding: 1rem 1.125rem;
  }
  .env-card__main {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }
  .env-card__name {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }
  .env-card__meta,
  .env-card__flags {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }
  .kind-badge {
    display: inline-block;
    padding: 1px 8px;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--brand);
    background: var(--brand-subtle);
    border-radius: 999px;
  }
  .gov-section {
    margin-bottom: 2.5rem;
    padding-bottom: 2rem;
    border-bottom: 1px solid var(--border);
  }
  .gov-section__head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
    flex-wrap: wrap;
  }
  .gov-section__title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 0.25rem;
  }
  .gov-section__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }
  .form-field--inline {
    min-width: 220px;
  }
  .env-section {
    display: flex;
    flex-direction: column;
  }
  .settings-title--sm {
    font-size: 1.0625rem;
  }
  @media (max-width: 640px) {
    .form-grid {
      grid-template-columns: 1fr;
    }
    .settings-header {
      flex-direction: column;
    }
  }
</style>
