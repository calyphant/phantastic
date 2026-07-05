<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/activity/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import type { MigrationResponse, TableActiveLock } from "$lib/api";
  import { displayState, STATE_LABELS, fmtDate } from "../../../../migrations/shared";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  // MigrationsApi has no table_name filter — this is a client-side, best-effort approximation
  // (string-scanning each migration's SQL for the table name), explicitly labeled as such rather
  // than presented as an authoritative table-scoped list (locked decision #3).
  let migrations = $state<MigrationResponse[]>([]);
  let migrationsLoading = $state(false);

  const tableMigrations = $derived(
    migrations.filter((m) => (m.up_sql ?? "").includes(ctx.tableName))
  );

  async function loadMigrations() {
    if (!ctx.connId) return;
    migrationsLoading = true;
    try {
      const res = await api.engine.migrations.list(ctx.connId, {});
      if (res.ok) migrations = res.data;
    } finally {
      migrationsLoading = false;
    }
  }

  let locks = $state<TableActiveLock[]>([]);
  let locksLoading = $state(false);

  async function loadLocks() {
    if (!ctx.connId || !ctx.tableName) return;
    locksLoading = true;
    try {
      const res = await api.engine.tables.listLocks(ctx.connId, ctx.tableName);
      if (res.ok) locks = res.data.locks;
    } finally {
      locksLoading = false;
    }
  }

  $effect(() => {
    if (ctx.connId) loadMigrations();
    if (ctx.connId && ctx.tableName) loadLocks();
  });
</script>

<div class="schema-section" id="schema-panel-activity">
  <div class="section-head section-head--static">
    <span class="section-head__title">Activity / Migrations</span>
    <span class="section-head__meta">Schema history and migrations</span>
  </div>

  <div class="activity-body">
    <div class="not-supported-banner">
      Possible matches based on a SQL text scan of migrations on this connection — not an
      authoritative table-scoped list.
    </div>

    {#if migrationsLoading}
      <p class="activity-copy">Loading migrations…</p>
    {:else if tableMigrations.length}
      <div class="activity-list">
        {#each tableMigrations as m (m.id)}
          <div class="activity-row">
            <div>
              <strong>{m.label}</strong>
              <span class="mono">{m.version}</span>
            </div>
            <span class="entity-tag">{STATE_LABELS[displayState(m)]}</span>
            <span class="activity-row__meta">{fmtDate(m.applied_at)}</span>
            <a class="btn btn--ghost btn--sm" href="/w/{ctx.slug}/connections/{ctx.connId}/migrations/{m.id}">Details</a>
          </div>
        {/each}
      </div>
    {:else}
      <p class="activity-copy">
        No migrations on this connection appear to reference this table by name in their SQL.
      </p>
    {/if}

    <div class="activity-links">
      <a class="btn btn--ghost btn--sm" href="/w/{ctx.slug}/connections/{ctx.connId}/migrations">Open migrations</a>
      <a class="btn btn--ghost btn--sm" href="/w/{ctx.slug}/connections/{ctx.connId}/schema/history-diff">Schema history diff</a>
    </div>

    <div class="locks-section">
      <span class="locks-section__title">Currently locked rows</span>
      {#if locksLoading}
        <span class="activity-copy">Loading locks…</span>
      {:else if locks.length}
        {#each locks as lock (lock.pk_value)}
          <div class="lock-row">
            <span class="mono">{lock.pk_value}</span>
            <span>{lock.user_email}</span>
            <span class="activity-row__meta">claimed {fmtDate(lock.claimed_at)}</span>
          </div>
        {/each}
      {:else}
        <span class="activity-copy">No rows currently locked for editing.</span>
      {/if}
    </div>
  </div>
</div>

<style>
  .schema-section {
    border-bottom: 1px solid var(--border);
  }

  .schema-section > .section-head {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    width: 100%;
    padding: 0.875rem 1.25rem;
  }

  .section-head__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .section-head__meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin-left: auto;
  }

  .not-supported-banner {
    padding: 0.625rem 0.75rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px dashed var(--border);
    border-radius: var(--radius-md);
  }

  .activity-body {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    padding: 0 1.25rem 1.25rem;
  }

  .activity-copy {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .activity-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .activity-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    font-size: 0.8125rem;
  }

  .activity-row__meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin-left: auto;
  }

  .activity-links {
    display: flex;
    gap: 0.5rem;
  }

  .entity-tag {
    display: inline-flex;
    align-items: center;
    padding: 1px 5px;
    border-radius: 3px;
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-muted);
    white-space: nowrap;
  }

  .mono {
    font-family: var(--font-mono);
  }

  .btn {
    display: inline-flex;
    align-items: center;
    padding: 0.1875rem 0.5rem;
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 500;
    border-radius: var(--radius-md);
    cursor: pointer;
    border: 1px solid transparent;
    white-space: nowrap;
    text-decoration: none;
  }
  .btn--ghost {
    background: var(--surface);
    color: var(--text-secondary);
    border-color: var(--border);
  }
  .btn--ghost:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .locks-section {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--border);
  }

  .locks-section__title {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
  }

  .lock-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    font-size: 0.8125rem;
    padding: 0.375rem 0;
  }
</style>
