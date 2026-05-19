<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onDestroy, onMount } from "svelte";
  import { createCalyphantApi, createSchemaChangeController } from "$lib/api";
  import PendingChangeBanners from "$lib/components/PendingChangeBanners.svelte";
  import SchemaChangeStatePanel from "$lib/components/SchemaChangeStatePanel.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import {
    applyLeaseFromLifecycle,
    isApplyLeaseActive,
    lifecycleMatchesConnection,
    shouldPollApplyStatusFromLifecycle,
    shouldRefreshSchemaFromLifecycle,
  } from "$lib/utils/schema-lifecycle";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    ApplyLeaseState,
    Migration,
    PendingSchemaChange,
    SchemaChangeControllerState,
  } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const migId = $derived(($page.params as Record<string, string>).migrationId);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  function migrationContract(m: Migration): Record<string, unknown> {
    const restoreRecord = m.generated_by === "restore";
    return {
      ...m,
      status: m.status ?? (m.applied ? "applied" : "pending"),
      migration_id: m.restore_migration_id ?? m.id,
      migration_version: m.version,
      migration_label: m.label,
      source_domain: m.source_domain ?? (restoreRecord ? "backups.restore" : "migrations"),
      source_action: m.source_action ?? (restoreRecord ? "restore" : "migration"),
      sql: m.up_sql ? [m.up_sql] : [],
      conflicts: m.conflict_report?.conflicts ?? [],
      message:
        m.message ??
        m.error ??
        (restoreRecord && !m.down_sql
          ? "Restore record is informational; rollback must be handled manually."
          : null),
      warnings: [
        ...(m.warnings ?? []),
        ...(restoreRecord && !m.down_sql
          ? [
              {
                code: "RESTORE_ROLLBACK_MANUAL",
                message:
                  m.rollback_unavailable_reason ??
                  "This restore record has no executable rollback SQL. Revert manually or restore from another backup.",
              },
            ]
          : []),
      ],
      advisory_only: m.advisory_only ?? restoreRecord,
    };
  }

  function restoreRollbackManualReason(m: Migration): string | null {
    if (m.generated_by !== "restore" || m.down_sql) return null;
    return (
      m.rollback_unavailable_reason ??
      "Restore records without down SQL are informational. To undo this restore, create a manual migration or restore a different backup."
    );
  }

  function scopedToast(
    status: number | undefined,
    fallbackTitle: string,
    fallbackMessage?: string
  ) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // ── State ──
  let migration = $state<Migration | null>(null);
  let loading = $state(true);
  let notFound = $state(false);
  let pendingChanges = $state<PendingSchemaChange[]>([]);

  // ── Actions ──
  let applying = $state(false);
  let rollingBack = $state(false);
  let applyStatusState = $state<ApplyLeaseState | null>(null);
  let lastApplyController = $state<SchemaChangeControllerState | null>(null);
  let applyStatusTimer: ReturnType<typeof setInterval> | null = null;
  let pollingApplyStatus = $state(false);
  let exporting = $state(false);
  let deleting = $state(false);
  let confirmDelete = $state(false);

  // ── Tab ──
  type Tab = "up" | "down";
  let activeTab = $state<Tab>("up");

  // ── Copy state ──
  let copiedUp = $state(false);
  let copiedDown = $state(false);

  async function refreshApplyStatus(): Promise<ApplyLeaseState | null> {
    if (!connId || pollingApplyStatus) return applyStatusState;
    pollingApplyStatus = true;
    try {
      const result = await api.engine.migrations.applyStatus(connId);
      if (result.ok) {
        applyStatusState = result.data;
        return result.data;
      }
    } finally {
      pollingApplyStatus = false;
    }
    return applyStatusState;
  }

  function startApplyStatusPolling() {
    if (applyStatusTimer) return;
    applyStatusTimer = setInterval(async () => {
      const state = await refreshApplyStatus();
      if (!applying && !isApplyLeaseActive(state)) stopApplyStatusPolling();
    }, 1500);
  }

  function stopApplyStatusPolling() {
    if (!applyStatusTimer) return;
    clearInterval(applyStatusTimer);
    applyStatusTimer = null;
  }

  function reconcileLifecycle(event: Event) {
    if (!lifecycleMatchesConnection(event, connId)) return;
    const lease = applyLeaseFromLifecycle(event);
    if (lease !== undefined) applyStatusState = lease ?? null;
    if (shouldPollApplyStatusFromLifecycle(event) || isApplyLeaseActive(applyStatusState)) {
      startApplyStatusPolling();
      refreshApplyStatus();
    }
    if (shouldRefreshSchemaFromLifecycle(event)) load();
  }

  async function loadPendingChanges() {
    if (!connId) return;
    const result = await api.engine.schema.pendingChanges(connId, { schema_name: "public" });
    if (result.ok) pendingChanges = result.data.pending_schema_changes ?? [];
  }

  async function load() {
    loading = true;
    const [r] = await Promise.all([api.engine.migrations.get(connId, migId), loadPendingChanges()]);
    if (r.ok) {
      migration = r.data;
    } else if (r.meta.status === 404) {
      notFound = true;
    } else {
      scopedToast(r.meta.status, "Couldn't load migration", r.error.error ?? "");
    }
    loading = false;
  }

  async function apply() {
    if (!migration || connectionApplyLeaseActive) return;
    applying = true;
    await refreshApplyStatus();
    startApplyStatusPolling();
    const r = await api.engine.migrations.apply(connId, migId);
    if (r.ok) {
      const controller = createSchemaChangeController(r.data);
      lastApplyController = controller;
      if (controller.apply_lease_state !== undefined)
        applyStatusState = controller.apply_lease_state;
      const updatedMigration = api.engine.migrations.migrationFromApplyResult(r.data);
      if (updatedMigration) migration = updatedMigration;
      const message =
        controller.canonical.message ?? controller.canonical.next_actions[0]?.message ?? undefined;
      if (controller.flags.is_applied) {
        toast.success("Migration applied", migration.label);
        await loadPendingChanges();
      } else if (
        controller.flags.is_blocked ||
        controller.flags.requires_review ||
        controller.flags.requires_schema_refresh
      ) {
        toast.warning(
          "Apply needs attention",
          message ?? "Review the backend apply state before retrying."
        );
        await refreshApplyStatus();
      } else {
        toast.info(
          "Migration apply queued",
          message ?? "Tracking final status from the apply lease."
        );
        await refreshApplyStatus();
      }
      await load();
    } else {
      const kind = api.engine.migrations.classifyFailure(r);
      const msgs: Record<string, string> = {
        insufficient_privileges: "No write privileges on this connection.",
        conflict_blocking: "Resolve the conflict before applying.",
        syntax_invalid: "Fix the SQL — it failed validation.",
        already_applied: "This migration is already applied.",
        execution_failed: r.error.error ?? "Execution failed on the database.",
      };
      toast.error("Apply failed", msgs[kind] ?? r.error.error ?? "");
    }
    applying = false;
    await refreshApplyStatus();
  }

  async function rollback() {
    if (!migration || connectionApplyLeaseActive) return;
    rollingBack = true;
    const r = await api.engine.migrations.rollback(connId, migId);
    if (r.ok) {
      toast.success("Rolled back", migration.label);
      migration = r.data;
      await loadPendingChanges();
    } else {
      const kind = api.engine.migrations.classifyFailure(r);
      const msgs: Record<string, string> = {
        rollback_not_allowed: "Only the most recently applied migration can be rolled back.",
        insufficient_privileges: "No write privileges on this connection.",
      };
      toast.error("Rollback failed", msgs[kind] ?? r.error.error ?? "");
    }
    rollingBack = false;
  }

  async function exportAlembic() {
    exporting = true;
    const r = await api.engine.migrations.export(connId, migId);
    if (r.ok) {
      const blob = new Blob([r.data.content], { type: "text/x-python" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = r.data.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      toast.success("Exported", r.data.filename);
    } else {
      scopedToast(r.meta.status, "Export failed", r.error.error ?? "");
    }
    exporting = false;
  }

  async function deleteMigration() {
    if (!migration || migration.applied) return;
    deleting = true;
    const r = await api.engine.migrations.delete(connId, migId);
    if (r.ok) {
      toast.success("Migration deleted");
      goto(`/w/${slug}/connections/${connId}/migrations`);
    } else {
      scopedToast(r.meta.status, "Delete failed", r.error.error ?? "");
      deleting = false;
      confirmDelete = false;
    }
  }

  async function copyCode(code: string, which: "up" | "down") {
    await navigator.clipboard.writeText(code).catch(() => {});
    if (which === "up") {
      copiedUp = true;
      setTimeout(() => (copiedUp = false), 2000);
    } else {
      copiedDown = true;
      setTimeout(() => (copiedDown = false), 2000);
    }
  }

  function fmtDate(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function fmtVersion(v: string): string {
    const m = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(v);
    if (m) return `${m[1]}-${m[2]}-${m[3]} at ${m[4]}:${m[5]}:${m[6]}`;
    return v;
  }

  const statusInfo = $derived(() => {
    if (!migration) return null;
    if (!migration.syntax_valid)
      return {
        label: "Invalid SQL",
        color: "var(--text-muted)",
        bg: "var(--surface-subtle)",
        border: "var(--border)",
      };
    if (migration.has_conflict)
      return {
        label: "Conflicted",
        color: "var(--error)",
        bg: "var(--error-subtle)",
        border: "var(--error-border)",
      };
    if (migration.applied)
      return {
        label: "Applied",
        color: "var(--success)",
        bg: "var(--success-subtle)",
        border: "var(--success-border)",
      };
    return {
      label: "Pending",
      color: "var(--text-secondary)",
      bg: "var(--surface-subtle)",
      border: "var(--border)",
    };
  });

  const generatedByLabel: Record<string, string> = {
    manual: "Written by hand",
    diff: "Schema diff",
    ai: "AI-generated",
    auto: "Auto-generated",
    restore: "From restore",
  };

  const canApply = $derived(migration && !isReadOnly && api.engine.migrations.canApply(migration));
  const canRollback = $derived(
    migration && migration.applied && !!migration.down_sql && !isReadOnly
  );
  const connectionApplyLeaseActive = $derived(isApplyLeaseActive(applyStatusState));
  const applyControlsDisabled = $derived(applying || rollingBack || connectionApplyLeaseActive);
  const canDelete = $derived(migration && !migration.applied && !isReadOnly);

  $effect(() => {
    if (applying || connectionApplyLeaseActive) startApplyStatusPolling();
    else stopApplyStatusPolling();
  });

  function handleLifecycleRefresh(event: Event) {
    reconcileLifecycle(event);
  }

  function handleConnectionRestored() {
    load();
    refreshApplyStatus();
  }

  onMount(() => {
    load();
    refreshApplyStatus();
    window.addEventListener("calyphant:connection-restored", handleConnectionRestored);
    window.addEventListener("calyphant:migration_lifecycle", handleLifecycleRefresh);
  });

  onDestroy(() => {
    window.removeEventListener("calyphant:connection-restored", handleConnectionRestored);
    window.removeEventListener("calyphant:migration_lifecycle", handleLifecycleRefresh);
    stopApplyStatusPolling();
  });
</script>

<svelte:head>
  <title>{migration?.label ?? "Migration"} — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="mig-page">
  <PendingChangeBanners
    changes={pendingChanges}
    connectionId={connId}
    workspaceSlug={slug}
    title="Migration blockers and pending schema changes"
    emptyTitle=""
    onrefresh={load}
  />

  <!-- ── Back + breadcrumb ── -->
  <div class="breadcrumb">
    <a href="/w/{slug}/connections/{connId}/migrations" class="back-link">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path
          d="M9 2L4 7l5 5"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      Migrations
    </a>
    <span class="breadcrumb__sep">/</span>
    <span class="breadcrumb__cur">
      {#if loading}Loading…{:else}{migration?.label ?? "Not found"}{/if}
    </span>
  </div>

  {#if loading}
    <!-- ── Skeleton ── -->
    <div class="skeleton-wrap">
      <div class="skel skel--title"></div>
      <div class="skel skel--sub"></div>
      <div class="skel skel--block"></div>
    </div>
  {:else if notFound}
    <div class="not-found">
      <div class="not-found__icon">
        <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
          <circle cx="20" cy="20" r="17" stroke="var(--border-strong)" stroke-width="1.5" />
          <path
            d="M20 13v8M20 25.5v.5"
            stroke="var(--text-muted)"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <h1 class="not-found__title">Migration not found</h1>
      <p class="not-found__sub">It may have been deleted, or you don't have access to it.</p>
      <a href="/w/{slug}/connections/{connId}/migrations" class="btn-outline">
        Back to migrations
      </a>
    </div>
  {:else if migration}
    {@const si = statusInfo()}

    <!-- ── Header ── -->
    <div class="mig-header">
      <div class="mig-header__top">
        <div class="mig-title-row">
          <h1 class="mig-title">{migration.label}</h1>
          {#if si}
            <span
              class="status-pill"
              style="color:{si.color}; background:{si.bg}; border-color:{si.border};"
            >
              {si.label}
            </span>
          {/if}
        </div>
        <div class="mig-actions">
          {#if canApply}
            <button class="btn-apply" onclick={apply} disabled={applyControlsDisabled}>
              {#if applying}
                <span class="spinner-xs"></span> Applying…
              {:else}
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path
                    d="M2 7h10M7 3l4 4-4 4"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                Apply
              {/if}
            </button>
          {/if}
          {#if canRollback}
            <button class="btn-rollback" onclick={rollback} disabled={applyControlsDisabled}>
              {#if rollingBack}
                <span class="spinner-xs"></span> Rolling back…
              {:else}
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path
                    d="M12 7H4M7 3l-4 4 4 4"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                Roll back
              {/if}
            </button>
          {/if}
          <button class="btn-export" onclick={exportAlembic} disabled={exporting}>
            {#if exporting}
              <span class="spinner-xs spinner-xs--dark"></span> Exporting…
            {:else}
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M7 2v7M4 6l3 3 3-3M2 11h10"
                  stroke="currentColor"
                  stroke-width="1.3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Export Alembic
            {/if}
          </button>
          {#if canDelete}
            <button class="btn-delete" onclick={() => (confirmDelete = true)} disabled={deleting}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M2 3h10l-.8 7.5a1 1 0 0 1-1 .9H3.8a1 1 0 0 1-1-.9L2 3z"
                  stroke="currentColor"
                  stroke-width="1.1"
                  stroke-linejoin="round"
                />
                <path
                  d="M1 3h12M4.5 3V2h5v1"
                  stroke="currentColor"
                  stroke-width="1.1"
                  stroke-linecap="round"
                />
              </svg>
              Delete
            </button>
          {/if}
        </div>
      </div>

      <!-- ── Meta grid ── -->
      <div class="meta-grid">
        <div class="meta-item">
          <span class="meta-label">Version</span>
          <span class="meta-val mono">{fmtVersion(migration.version)}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Order</span>
          <span class="meta-val mono">#{migration.order_index}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Source</span>
          <span class="meta-val"
            >{generatedByLabel[migration.generated_by] ?? migration.generated_by}</span
          >
        </div>
        <div class="meta-item">
          <span class="meta-label">Created</span>
          <span class="meta-val">{fmtDate(migration.created_at)}</span>
        </div>
        {#if migration.applied_at}
          <div class="meta-item">
            <span class="meta-label">Applied</span>
            <span class="meta-val" style="color: var(--success);"
              >{fmtDate(migration.applied_at)}</span
            >
          </div>
        {/if}
        {#if migration.rolled_back_at}
          <div class="meta-item">
            <span class="meta-label">Rolled back</span>
            <span class="meta-val" style="color: var(--warning);"
              >{fmtDate(migration.rolled_back_at)}</span
            >
          </div>
        {/if}
        <div class="meta-item">
          <span class="meta-label">Syntax</span>
          <span
            class="meta-val"
            style="color: {migration.syntax_valid ? 'var(--success)' : 'var(--error)'};"
          >
            {migration.syntax_valid ? "Valid" : "Invalid"}
          </span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Has rollback</span>
          <span class="meta-val">{migration.down_sql ? "Yes" : "No"}</span>
        </div>
      </div>

      {#if restoreRollbackManualReason(migration)}
        <div class="mig-info mig-info--restore">
          <div class="mig-info__head">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="var(--warning)" stroke-width="1.2" />
              <path
                d="M7 4.5v3M7 9v.5"
                stroke="var(--warning)"
                stroke-width="1.3"
                stroke-linecap="round"
              />
            </svg>
            Rollback is manual for this restore record
          </div>
          <p>{restoreRollbackManualReason(migration)}</p>
        </div>
      {/if}

      <!-- ── Error ── -->
      {#if migration.error}
        <div class="mig-error">
          <div class="mig-error__head">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2" />
              <path
                d="M7 4.5v3M7 9v.5"
                stroke="var(--error)"
                stroke-width="1.3"
                stroke-linecap="round"
              />
            </svg>
            Last execution error
          </div>
          <pre class="mig-error__text">{migration.error}</pre>
        </div>
      {/if}

      <!-- ── Conflict report ── -->
      {#if migration.has_conflict && migration.conflict_report}
        <div class="conflict-box">
          <div class="conflict-box__head">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M7 1.5L12.5 12H1.5L7 1.5z"
                fill="var(--error-subtle)"
                stroke="var(--error)"
                stroke-width="1.1"
                stroke-linejoin="round"
              />
              <path
                d="M7 5.5v3M7 10v.4"
                stroke="var(--error)"
                stroke-width="1.2"
                stroke-linecap="round"
              />
            </svg>
            Conflict detected
          </div>
          <p class="conflict-box__summary">{migration.conflict_report.summary}</p>
          {#if migration.conflict_report.conflicts.length > 0}
            <div class="conflict-list">
              {#each migration.conflict_report.conflicts as c (c.migration_id)}
                <div class="conflict-item">
                  <span class="conflict-type">{c.conflict_type}</span>
                  <span class="conflict-desc">{c.description}</span>
                  {#if c.affected_objects.length > 0}
                    <div class="conflict-objects">
                      {#each c.affected_objects as obj (obj)}
                        <code class="obj-chip">{obj}</code>
                      {/each}
                    </div>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
          <p class="conflict-hint">
            Go back to the <a href="/w/{slug}/connections/{connId}/migrations">migrations list</a> to
            resolve this conflict.
          </p>
        </div>
      {/if}
    </div>

    {#if connectionApplyLeaseActive && applyStatusState}
      <div class="apply-lease-banner">
        <div>
          <strong>Connection apply lease active</strong>
          <p>
            {applyStatusState.migration_label ??
              applyStatusState.migration_version ??
              "A migration apply is in progress"}
            {applyStatusState.started_at
              ? ` · started ${fmtDate(applyStatusState.started_at)}`
              : ""}
          </p>
        </div>
        <button class="btn-export" onclick={refreshApplyStatus} disabled={pollingApplyStatus}>
          {pollingApplyStatus ? "Checking…" : "Refresh status"}
        </button>
      </div>
    {/if}

    {#if lastApplyController?.should_render}
      <SchemaChangeStatePanel
        response={lastApplyController.raw}
        title="Latest migration apply state"
      />
    {/if}

    <SchemaChangeStatePanel response={migrationContract(migration)} title="Migration contract" />

    <!-- ── SQL Panel ── -->
    <div class="sql-panel">
      <div class="sql-tabs">
        <button
          class="sql-tab {activeTab === 'up' ? 'sql-tab--active' : ''}"
          onclick={() => (activeTab = "up")}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M2 6h8M6 2l4 4-4 4"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Up SQL
          <span class="tab-badge tab-badge--up">apply</span>
        </button>
        <button
          class="sql-tab {activeTab === 'down' ? 'sql-tab--active' : ''} {!migration!.down_sql
            ? 'sql-tab--disabled'
            : ''}"
          onclick={() => migration!.down_sql && (activeTab = "down")}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M10 6H2M6 2L2 6l4 4"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Down SQL
          {#if migration.down_sql}
            <span class="tab-badge tab-badge--down">rollback</span>
          {:else}
            <span class="tab-badge tab-badge--none">none</span>
          {/if}
        </button>
      </div>

      <div class="sql-body">
        {#if activeTab === "up"}
          <div class="sql-toolbar">
            <span class="sql-lines">{migration.up_sql.split("\n").length} lines</span>
            <button class="copy-btn" onclick={() => copyCode(migration!.up_sql, "up")}>
              {#if copiedUp}
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path
                    d="M2.5 6.5l3 3 5-5"
                    stroke="var(--success)"
                    stroke-width="1.3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                Copied!
              {:else}
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <rect
                    x="4.5"
                    y="1.5"
                    width="7"
                    height="8.5"
                    rx="1"
                    stroke="currentColor"
                    stroke-width="1.1"
                  />
                  <path
                    d="M2.5 4H2a1 1 0 0 0-1 1v6.5A1 1 0 0 0 2 12.5h6a1 1 0 0 0 1-1v-.5"
                    stroke="currentColor"
                    stroke-width="1.1"
                  />
                </svg>
                Copy
              {/if}
            </button>
          </div>
          <pre class="sql-code"><code>{migration.up_sql}</code></pre>
        {:else if migration.down_sql}
          <div class="sql-toolbar">
            <span class="sql-lines">{migration.down_sql.split("\n").length} lines</span>
            <button class="copy-btn" onclick={() => copyCode(migration!.down_sql!, "down")}>
              {#if copiedDown}
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path
                    d="M2.5 6.5l3 3 5-5"
                    stroke="var(--success)"
                    stroke-width="1.3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                Copied!
              {:else}
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <rect
                    x="4.5"
                    y="1.5"
                    width="7"
                    height="8.5"
                    rx="1"
                    stroke="currentColor"
                    stroke-width="1.1"
                  />
                  <path
                    d="M2.5 4H2a1 1 0 0 0-1 1v6.5A1 1 0 0 0 2 12.5h6a1 1 0 0 0 1-1v-.5"
                    stroke="currentColor"
                    stroke-width="1.1"
                  />
                </svg>
                Copy
              {/if}
            </button>
          </div>
          <pre class="sql-code"><code>{migration.down_sql}</code></pre>
        {/if}
      </div>
    </div>

    <!-- ── Checksum ── -->
    <div class="checksum-row">
      <span class="checksum-label">Checksum</span>
      <code class="checksum-val">{migration.checksum}</code>
    </div>
  {/if}
</div>

<!-- ── Delete confirm modal ── -->
{#if confirmDelete && migration}
  <div
    class="modal-backdrop"
    role="presentation"
    tabindex="-1"
    onclick={() => (confirmDelete = false)}
    onkeydown={(e) => e.key === "Escape" && (confirmDelete = false)}
  >
    <div
      class="modal"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <div class="modal__head">
        <div class="modal__icon">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <path
              d="M2 5h18l-1.4 13.5a1.5 1.5 0 0 1-1.5 1.3H4.9a1.5 1.5 0 0 1-1.5-1.3L2 5z"
              stroke="var(--error)"
              stroke-width="1.4"
              stroke-linejoin="round"
            />
            <path
              d="M1 5h20M7.5 5V3.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1V5"
              stroke="var(--error)"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <h2 class="modal__title">Delete this migration?</h2>
      </div>
      <div class="modal__body">
        <p class="modal__text">
          You're about to permanently delete <strong>"{migration.label}"</strong>. This can't be
          undone. Only unapplied migrations can be deleted.
        </p>
      </div>
      <div class="modal__footer">
        <button class="btn-ghost-sm" onclick={() => (confirmDelete = false)}>Cancel</button>
        <button class="btn-danger" onclick={deleteMigration} disabled={deleting}>
          {deleting ? "Deleting…" : "Yes, delete it"}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .apply-lease-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1rem;
    border: 1px solid color-mix(in oklab, var(--warning) 35%, var(--border));
    border-radius: var(--radius-lg);
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
  }

  .apply-lease-banner strong {
    display: block;
    color: var(--text-primary);
    font-size: 0.875rem;
  }

  .apply-lease-banner p {
    margin: 0.25rem 0 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .mig-page {
    max-width: 900px;
    margin: 0 auto;
    padding: 1.5rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* ── Breadcrumb ── */
  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--brand);
    text-decoration: none;
    font-weight: 500;
    transition: color 0.15s;
  }
  .back-link:hover {
    color: var(--brand-hover);
  }

  .breadcrumb__sep {
    opacity: 0.4;
  }
  .breadcrumb__cur {
    color: var(--text-secondary);
    max-width: 40ch;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ── Skeleton ── */
  .skeleton-wrap {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 1.5rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
  }

  .skel {
    border-radius: 4px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }
  .skel--title {
    height: 28px;
    width: 55%;
  }
  .skel--sub {
    height: 14px;
    width: 35%;
  }
  .skel--block {
    height: 200px;
    width: 100%;
    margin-top: 8px;
  }
  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  /* ── Not found ── */
  .not-found {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    padding: 4rem 2rem;
    text-align: center;
  }
  .not-found__icon {
    opacity: 0.5;
  }
  .not-found__title {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .not-found__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* ── Header ── */
  .mig-header {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    animation: fade-up 0.2s ease both;
  }

  @keyframes fade-up {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .mig-header__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .mig-title-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
    min-width: 0;
    flex: 1;
  }

  .mig-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.025em;
    font-family: var(--font-mono);
    min-width: 0;
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border: 1px solid;
    flex-shrink: 0;
  }

  .mig-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  /* ── Meta grid ── */
  .meta-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .meta-item {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 0.75rem 1rem;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .meta-item:last-child {
    border-right: none;
  }

  .meta-label {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }

  .meta-val {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-primary);
  }

  .mono {
    font-family: var(--font-mono);
  }

  /* ── Error/info boxes ── */
  .mig-error,
  .mig-info {
    border-radius: var(--radius-lg);
    padding: 0.875rem 1rem;
  }

  .mig-error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface-subtle));
    border: 1px solid var(--error-border);
  }

  .mig-info {
    background: color-mix(in oklab, var(--warning) 7%, var(--surface-subtle));
    border: 1px solid var(--warning-border);
  }

  .mig-info p {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.55;
  }

  .mig-error__head,
  .mig-info__head {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 0.8125rem;
    font-weight: 700;
    margin-bottom: 0.5rem;
  }

  .mig-error__head {
    color: var(--error);
  }

  .mig-info__head {
    color: var(--warning);
  }

  .mig-error__text {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    white-space: pre-wrap;
    line-height: 1.6;
  }

  /* ── Conflict box ── */
  .conflict-box {
    background: color-mix(in oklab, var(--error) 5%, var(--surface-subtle));
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
    padding: 1rem;
  }

  .conflict-box__head {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--error);
    margin-bottom: 0.5rem;
  }

  .conflict-box__summary {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0 0 0.75rem;
    line-height: 1.5;
  }

  .conflict-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-bottom: 0.75rem;
  }

  .conflict-item {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 0.625rem 0.875rem;
    background: var(--surface);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
  }

  .conflict-type {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--error);
  }

  .conflict-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .conflict-objects {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
    margin-top: 4px;
  }

  .obj-chip {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    padding: 2px 6px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 3px;
    color: var(--text-muted);
  }

  .conflict-hint {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .conflict-hint a {
    color: var(--brand);
    font-weight: 500;
    text-decoration: none;
  }

  /* ── SQL panel ── */
  .sql-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    animation: fade-up 0.25s ease 0.05s both;
  }

  .sql-tabs {
    display: flex;
    border-bottom: 1px solid var(--border);
    padding: 0 1.25rem;
    background: var(--surface-subtle);
  }

  .sql-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.75rem 1rem;
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    transition:
      color 0.15s,
      border-color 0.15s;
    white-space: nowrap;
  }
  .sql-tab:hover:not(.sql-tab--disabled) {
    color: var(--text-primary);
  }
  .sql-tab--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }
  .sql-tab--disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .tab-badge {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid;
  }
  .tab-badge--up {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }
  .tab-badge--down {
    background: var(--warning-subtle);
    color: var(--warning);
    border-color: var(--warning-border);
  }
  .tab-badge--none {
    background: var(--surface);
    color: var(--text-muted);
    border-color: var(--border);
  }

  .sql-body {
    position: relative;
  }

  .sql-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .sql-lines {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .copy-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .copy-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .sql-code {
    margin: 0;
    padding: 1.25rem 1.5rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    line-height: 1.7;
    color: var(--text-primary);
    overflow-x: auto;
    white-space: pre;
    tab-size: 2;
    background: var(--surface);
    max-height: 520px;
    overflow-y: auto;
  }

  /* ── Checksum ── */
  .checksum-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.625rem 0;
  }

  .checksum-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    flex-shrink: 0;
  }

  .checksum-val {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    word-break: break-all;
  }

  /* ── Action buttons ── */
  .btn-apply {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--success);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
  }
  .btn-apply:hover:not(:disabled) {
    opacity: 0.88;
  }
  .btn-apply:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn-rollback {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: color-mix(in oklab, var(--warning) 12%, var(--surface));
    color: var(--warning);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-rollback:hover:not(:disabled) {
    background: color-mix(in oklab, var(--warning) 18%, var(--surface));
  }
  .btn-rollback:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn-export {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--surface);
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.15s;
  }
  .btn-export:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn-export:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn-delete {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--error-subtle);
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-delete:hover:not(:disabled) {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }
  .btn-delete:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn-outline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: transparent;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 500;
    text-decoration: none;
    transition: border-color 0.15s;
  }
  .btn-outline:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  /* ── Spinners ── */
  .spinner-xs {
    width: 12px;
    height: 12px;
    border: 1.5px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
    flex-shrink: 0;
  }
  .spinner-xs--dark {
    border-color: rgba(0, 0, 0, 0.15);
    border-top-color: var(--text-secondary);
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* ── Modal ── */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.45);
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    backdrop-filter: blur(3px);
    animation: fade-in 0.15s ease both;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    width: 100%;
    max-width: 420px;
    overflow: hidden;
    box-shadow: var(--shadow-xl);
    animation: scale-in 0.18s ease both;
  }
  @keyframes scale-in {
    from {
      transform: scale(0.95);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }

  .modal__head {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 1.25rem 1.5rem;
    border-bottom: 1px solid var(--border);
  }

  .modal__icon {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--error-subtle);
    border: 2px solid var(--error-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .modal__title {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .modal__body {
    padding: 1.25rem 1.5rem;
  }

  .modal__text {
    font-size: 0.9rem;
    color: var(--text-secondary);
    line-height: 1.6;
    margin: 0;
  }
  .modal__text strong {
    color: var(--text-primary);
  }

  .modal__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 1rem 1.5rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .btn-ghost-sm {
    padding: 0.4375rem 0.875rem;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.15s;
  }
  .btn-ghost-sm:hover {
    border-color: var(--border-strong);
  }

  .btn-danger {
    padding: 0.4375rem 0.875rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
  }
  .btn-danger:hover:not(:disabled) {
    opacity: 0.88;
  }
  .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  @media (max-width: 640px) {
    .mig-page {
      padding: 1rem 1rem 3rem;
    }
    .mig-header__top {
      flex-direction: column;
    }
    .mig-actions {
      width: 100%;
    }
    .meta-grid {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
