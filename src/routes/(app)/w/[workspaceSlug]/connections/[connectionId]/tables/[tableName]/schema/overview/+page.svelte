<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/overview/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { createMigrationTimelineState } from "$lib/stores/migrations/timeline.svelte";
  import MigrationBadges from "$lib/components/migrations/MigrationBadges.svelte";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { SchemaTableSummary, SchemaPendingMigrationSummary } from "$lib/api";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  let summary = $state<SchemaTableSummary | null>(null);
  let summaryLoading = $state(false);
  let pending = $state<SchemaPendingMigrationSummary[]>([]);
  let pendingTotal = $state(0);
  let pendingLoading = $state(false);

  async function loadSummary() {
    if (!ctx.connId || !ctx.tableName) return;
    summaryLoading = true;
    try {
      const res = await api.engine.schema.tables(ctx.connId, { schema_name: ctx.schemaName });
      if (res.ok) {
        summary = res.data.tables.find((t) => t.name === ctx.tableName) ?? null;
      }
    } finally {
      summaryLoading = false;
    }
  }

  const migrationContext = {
    workspaceSlug: ctx.slug,
    connectionId: ctx.connId,
    api: api.engine.migrations,
    getToken: () => readAccessToken(),
  };
  const migrationTimeline = createMigrationTimelineState(migrationContext);

  async function loadTableMigrations() {
    if (!ctx.connId || !ctx.tableName) return;
    await migrationTimeline.load({ table_name: ctx.tableName, limit: 25 });
  }

  async function loadPending() {
    if (!ctx.connId || !ctx.tableName) return;
    pendingLoading = true;
    try {
      const res = await api.engine.schema.pendingChanges(ctx.connId, {
        table_name: ctx.tableName,
        schema_name: ctx.schemaName,
      });
      if (res.ok) {
        pending = res.data.pending;
        pendingTotal = res.data.total;
      } else {
        toast.error("Failed to load pending changes", res.error.error);
      }
    } finally {
      pendingLoading = false;
    }
  }

  $effect(() => {
    if (ctx.connId && ctx.tableName) {
      void ctx.schemaName;
      loadSummary();
      loadPending();
      loadTableMigrations();
    }
  });

  const details = $derived(ctx.details);
  const primaryKeyColumns = $derived(
    (details?.columns ?? []).filter((c) => c.primary_key).map((c) => c.name)
  );
  const primaryKeySummary = $derived(
    primaryKeyColumns.length ? primaryKeyColumns.join(", ") : "No primary key"
  );
</script>

<div class="overview">
  {#if ctx.loading && !details}
    <div class="overview-loading">
      <div class="overview-loading__spinner"></div>
      <p>Loading schema…</p>
    </div>
  {:else if !details}
    <div class="overview-empty">
      <p>No schema data. Click refresh to load.</p>
      <button class="btn btn--ghost" onclick={() => ctx.refresh()}>Refresh</button>
    </div>
  {:else}
    <div class="overview-head">
      <span class="overview-head__title">Overview</span>
      {#if summary}
        <span class="overview-head__meta">{summary.kind.replaceAll("_", " ")}</span>
      {/if}
    </div>

    <div class="overview-grid">
      <div class="stat-card">
        <span class="stat-card__val stat-card__val--sm mono">{details.name}</span>
        <span class="stat-card__label">table name</span>
      </div>
      <div class="stat-card">
        <span class="stat-card__val stat-card__val--sm">
          {#if summaryLoading}…{:else}{summary?.kind.replaceAll("_", " ") ?? "unknown"}{/if}
        </span>
        <span class="stat-card__label">table kind</span>
      </div>
      <div class="stat-card">
        <span class="stat-card__val">
          {#if summaryLoading}…{:else}{summary?.row_estimate?.toLocaleString() ?? "—"}{/if}
        </span>
        <span class="stat-card__label">row estimate</span>
      </div>
      <div class="stat-card">
        <span class="stat-card__val">{details.columns.length}</span>
        <span class="stat-card__label">column count</span>
      </div>
      <div class="stat-card stat-card--wide">
        <span class="stat-card__val stat-card__val--sm mono">{primaryKeySummary}</span>
        <span class="stat-card__label">primary key summary</span>
      </div>
      <div class="stat-card">
        <span class="stat-card__val">{details.foreign_keys.length}</span>
        <span class="stat-card__label">foreign key count</span>
      </div>
      <div class="stat-card">
        <span class="stat-card__val">{(details.unique_constraints ?? []).length}</span>
        <span class="stat-card__label">unique constraints</span>
      </div>
      <div class="stat-card">
        <span class="stat-card__val">{details.check_constraints.length}</span>
        <span class="stat-card__label">check constraints</span>
      </div>
      <div class="stat-card">
        <span class="stat-card__val">{details.indexes.length}</span>
        <span class="stat-card__label">index count</span>
      </div>
      <div class="stat-card stat-card--rls" class:stat-card--rls-on={details.rls.enabled}>
        <span class="stat-card__val">
          {details.rls.enabled ? (details.rls.forced ? "Enabled (forced)" : "Enabled") : "Disabled"}
        </span>
        <span class="stat-card__label">RLS status</span>
      </div>
      <div class="stat-card">
        <span class="stat-card__val">{details.policies.length}</span>
        <span class="stat-card__label">policy count</span>
      </div>
      <div class="stat-card" class:stat-card--warn={pendingTotal > 0}>
        <span class="stat-card__val">{pendingLoading ? "…" : pendingTotal}</span>
        <span class="stat-card__label">pending migrations touching this table</span>
      </div>
    </div>

    <div class="table-migrations">
      <div class="table-migrations__head">
        <div>
          <span class="pending-list__title">Migration history for this table</span>
          <p>Backend-authoritative migrations filtered by <code>{ctx.tableName}</code>.</p>
        </div>
        <a
          class="btn btn--ghost btn--sm"
          href="/w/{ctx.slug}/connections/{ctx.connId}/migrations?table_name={encodeURIComponent(
            ctx.tableName
          )}">Open timeline</a
        >
      </div>
      {#if migrationTimeline.list.status === "loading"}
        <p class="activity-copy">Loading table migrations…</p>
      {:else if migrationTimeline.list.status === "error"}
        <p class="activity-copy activity-copy--error" role="alert">
          {migrationTimeline.list.error?.recovery.message}
        </p>
      {:else if migrationTimeline.list.status === "empty"}
        <p class="activity-copy">No migrations touch this table yet.</p>
      {:else}
        <div class="table-migration-list">
          {#each migrationTimeline.list.data ?? [] as migration (migration.id)}
            <a
              class="table-migration-row"
              href="/w/{ctx.slug}/connections/{ctx.connId}/migrations/{migration.id}"
            >
              <span><strong>{migration.version}</strong>{migration.label}</span>
              <MigrationBadges
                kind="status"
                label="Status"
                value={migration.derived_status ?? migration.status}
              />
            </a>
          {/each}
        </div>
      {/if}
    </div>

    {#if pending.length}
      <div class="pending-list">
        <span class="pending-list__title">Pending changes</span>
        {#each pending as change (change.migration_id)}
          <div class="pending-row">
            <span class="pending-row__label"
              >{change.label ?? change.version ?? change.migration_id}</span
            >
            {#if change.status}<span class="entity-tag">{change.status}</span>{/if}
            {#if change.object_type}<span class="pending-row__meta"
                >{change.object_type}{change.object_name ? ` · ${change.object_name}` : ""}</span
              >{/if}
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .overview {
    padding: 0 0 4rem;
  }

  .overview-loading,
  .overview-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding: 3rem 1rem;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  .overview-loading__spinner {
    width: 22px;
    height: 22px;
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

  .overview-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 1rem 1.25rem 0.5rem;
  }

  .overview-head__title {
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .overview-head__meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    text-transform: capitalize;
  }

  .overview-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 0.75rem;
    padding: 0.5rem 1.25rem;
  }

  .stat-card {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.75rem 0.875rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .stat-card--wide {
    grid-column: span 2;
  }

  .stat-card__val {
    font-family: var(--font-mono);
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .stat-card__val--sm {
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .stat-card__label {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .stat-card--rls-on {
    border-color: var(--success-border, var(--border));
  }

  .stat-card--rls-on .stat-card__val {
    color: var(--success, var(--text-primary));
  }

  .stat-card--warn {
    border-color: var(--warning-border);
  }

  .stat-card--warn .stat-card__val {
    color: var(--warning);
  }

  .mono {
    font-family: var(--font-mono);
  }

  .table-migrations {
    margin: 1rem 1.25rem;
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }

  .table-migrations__head,
  .table-migration-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .table-migrations__head p {
    margin: 0.25rem 0 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .table-migration-list {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .table-migration-row {
    color: inherit;
    text-decoration: none;
    padding: 0.7rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .table-migration-row strong {
    display: block;
  }

  .activity-copy--error {
    color: var(--error);
  }

  .pending-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: 0.5rem 1.25rem 0;
    padding: 0.75rem 0.875rem;
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    background: color-mix(in oklab, var(--warning) 6%, var(--surface));
  }

  .pending-list__title {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--text-primary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .pending-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
  }

  .pending-row__label {
    font-family: var(--font-mono);
    color: var(--text-primary);
  }

  .pending-row__meta {
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .entity-tag {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--text-secondary);
  }

  .btn {
    padding: 0.375rem 0.875rem;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .btn--ghost:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
</style>
