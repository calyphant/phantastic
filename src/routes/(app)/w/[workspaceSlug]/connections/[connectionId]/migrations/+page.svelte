<script lang="ts">
  import { page } from "$app/state";
  import { onDestroy, onMount, untrack } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type {
    ConnectionResponse,
    MigrationResponse,
    TeamsWorkspace,
    TeamsWorkspaceMember,
  } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { getMigrationApplyStatusContext } from "#lib/stores/migrations/apply-status-context.ts";
  import {
    createMigrationTimelineState,
    createTimelineFetchersFromApi,
    timelineRowStatus,
    type TimelineActionDescriptor,
    type TimelineRowAction,
    type TimelineUserRole,
  } from "#lib/stores/migrations/timeline-state.svelte.ts";
  import { createDetailFetchersFromApi } from "#lib/stores/migrations/detail-state.svelte.ts";
  import { createConflictPanelFetchersFromApi } from "#lib/stores/migrations/conflict-panel-state.svelte.ts";
  import {
    createMigrationExportAction,
    createExportFetcherFromApi,
  } from "#lib/stores/migrations/export-action.svelte.ts";
  import MigrationDetailPanel from "#lib/components/migrations/MigrationDetailPanel.svelte";
  import Modal from "#lib/components/ui/Modal.svelte";
  import MigrationApplyConfirmationModal from "#lib/components/migrations/MigrationApplyConfirmationModal.svelte";
  import MigrationApplyAllReviewModal from "#lib/components/migrations/MigrationApplyAllReviewModal.svelte";
  import MigrationRollbackConfirmationModal from "#lib/components/migrations/MigrationRollbackConfirmationModal.svelte";
  import MigrationDeleteConfirmationModal from "#lib/components/migrations/MigrationDeleteConfirmationModal.svelte";
  import { schemaEpoch } from "#lib/stores/schema-epoch.svelte.ts";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived(page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived(page.data?.connectionId as string);
  const slug = $derived(page.data?.workspaceSlug as string);
  // Deep-link for admins on `outside_apply_window` blockers — hosted here so
  // the two apply modals reuse the same URL and don't drift (§ 4.7.8 → apply
  // blocker panel deep-link). Governance lives in workspace settings; the
  // connection param preselects this connection there.
  const governanceSettingsHref = $derived(
    `/w/${slug}/settings/migrations?tab=governance&connection=${connId}`
  );

  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const baselineRequired = $derived(conn?.lifecycle_state === "baseline_required");

  // The connection layout doesn't yet expose a per-connection viewer role for
  // this workspace (that resolution is queued for the layout & navigation task,
  // todo #44). Until then we render row actions with the widest role that also
  // respects every other gate — the modals themselves re-check via the API
  // response, so this only decides visibility in the row menu.
  const viewerRole: TimelineUserRole = "admin";

  // svelte-ignore state_referenced_locally
  const initialConnId = connId;

  // Shared with the migrations sub-layout — the layout owns the single
  // apply-status poller and the workspace-event dispatcher; we read the same
  // signal instead of standing up parallel workers.
  const applyStatusCtx = getMigrationApplyStatusContext();
  const dispatcher = applyStatusCtx.dispatcher;

  // Initial gate values reflect the derived state at construction time; the
  // $effect below keeps them live as the layout signals change.
  // svelte-ignore state_referenced_locally
  const initialIsReadOnly = isReadOnly;
  // svelte-ignore state_referenced_locally
  const initialBaselineRequired = baselineRequired;

  const timelineState = createMigrationTimelineState({
    connectionId: initialConnId,
    fetchers: createTimelineFetchersFromApi(api.engine.migrations),
    gates: {
      role: viewerRole,
      isReadOnly: initialIsReadOnly,
      baselineRequired: initialBaselineRequired,
      applying: false,
    },
    eventDispatcher: dispatcher,
    // The timeline's client-side series filter is reconciled automatically
    // by timeline-state on active-series events (todo #34 / § 4.7.1). The
    // callback below is optional additional wiring for page-level banners
    // or filter dropdowns once those land; no work needed here yet.
  });

  // Keep the gate values live — read-only / baseline flip during a session
  // (e.g. after baseline completes), and the row action set must reflect that
  // without a page reload. `applying` is excluded: timelineState owns that
  // field itself via setApplyStatus (below), so reading it back out here just
  // to write it back in made this effect depend on its own output.
  $effect(() => {
    const gates = { role: viewerRole, isReadOnly, baselineRequired };
    untrack(() => timelineState.setGates(gates));
  });

  const detailFetchers = {
    ...createDetailFetchersFromApi(api.engine.migrations),
    // Audit-page endpoint, scoped to the selected migration. The detail
    // state calls it with (connectionId, migrationId, signal); the extra
    // signal arg is accepted and ignored — listEvents is a short GET.
    listEvents: (id: string, migId: string) =>
      api.engine.migrations.listEvents(id, { migration_id: migId }),
  };
  const conflictPanelFetchers = createConflictPanelFetchersFromApi(api.engine.migrations);

  // `/conflicts` returns the union of resolution strategies the backend will
  // accept for this connection. Feed it into the detail panel's mounted
  // conflict UI so the resolve tab shows only the strategies that will land.
  const conflictResolutionOptions = $derived(
    timelineState.snapshot.conflicts.status === "loaded"
      ? timelineState.snapshot.conflicts.data.resolution_options
      : undefined
  );

  // Approval-widget context for the detail modal — same seams as the
  // approvals page (members for reviewer names, current user for actions).
  // Workspace/user come from the shared layout data; when absent the widget
  // context stays undefined and the tab falls back to the status headline.
  const workspace = $derived(page.data?.workspace as TeamsWorkspace | undefined);
  const currentUserId = $derived((page.data?.user?.id as string | undefined) ?? "");
  let members = $state<TeamsWorkspaceMember[]>([]);

  onMount(async () => {
    if (!workspace?.id) return;
    const result = await api.iam.teams.listWorkspaceMembers(workspace.id);
    if (result.ok) members = result.data.members ?? [];
  });

  const approvalWidgetFetchers = {
    approvalStatus: (id: string, migId: string) => api.engine.migrations.approvalStatus(id, migId),
    createApprovalRequest: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.createApprovalRequest>[2]
    ) => api.engine.migrations.createApprovalRequest(id, migId, body),
    reviewApproval: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.reviewApproval>[2]
    ) => api.engine.migrations.reviewApproval(id, migId, body),
    cancelApproval: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.cancelApproval>[2]
    ) => api.engine.migrations.cancelApproval(id, migId, body),
    listApprovalComments: (
      id: string,
      migId: string,
      params: Parameters<typeof api.engine.migrations.listApprovalComments>[2]
    ) => api.engine.migrations.listApprovalComments(id, migId, params),
    addApprovalComment: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.addApprovalComment>[2]
    ) => api.engine.migrations.addApprovalComment(id, migId, body),
  };

  // Element that opened the detail modal (row click). Focus returns there on
  // close; deep-link opens have no trigger, so the restore is guarded.
  let detailTrigger: HTMLElement | null = null;

  function handleCloseDetail(): void {
    timelineState.selectMigration(null);
    if (detailTrigger?.isConnected) detailTrigger.focus();
    detailTrigger = null;
  }

  // Lock background scroll while the detail modal is open. Effect-only (no
  // onDestroy document access) so SSR teardown never touches the DOM.
  $effect(() => {
    if (!timelineState.snapshot.selectedMigrationId) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  });

  function handleConflictResolved() {
    // Doc: "Refetch migration list and conflict report after resolution."
    timelineState.refresh();
    schemaEpoch.bump(connId);
  }
  function handleConflictSplit() {
    // Doc: "On success, remove the original migration from the list and add
    // the new migrations." A full refresh reconciles both sides.
    timelineState.refresh();
    schemaEpoch.bump(connId);
  }
  function handleConflictRenameApplied(updated: MigrationResponse) {
    timelineState.replaceMigration(updated);
    timelineState.refresh();
    schemaEpoch.bump(connId);
  }

  // Row-level "Export as Alembic" reuses the shared action so the timeline row
  // and the detail panel share one download side-effect and one classifier.
  // A single instance covers the whole page — the action guards duplicate
  // clicks itself and aborts an in-flight run when a different row is chosen.
  const rowExportAction = createMigrationExportAction({
    fetch: createExportFetcherFromApi(api.engine.migrations),
    classifyFailure: (failure) => api.engine.migrations.classifyFailure(failure),
  });

  // Forward the shared poller's status into the timeline gates. The context
  // getter is reactive — this effect re-runs on every apply-status update.
  $effect(() => {
    const status = applyStatusCtx.status;
    if (status) untrack(() => timelineState.setApplyStatus(status));
  });

  onDestroy(() => {
    timelineState.dispose();
    rowExportAction.dispose();
  });

  // Deep-link: `?migration={id}` (used by PendingChangeBanners today, and by
  // anything else that wants to open a specific row's detail without owning
  // the state module itself) opens the detail panel for that id.
  $effect(() => {
    const wanted = page.url.searchParams.get("migration");
    untrack(() => {
      if (wanted && timelineState.snapshot.selectedMigrationId !== wanted) {
        timelineState.selectMigration(wanted);
      }
    });
  });

  const migrations = $derived(
    timelineState.snapshot.migrations.status === "loaded"
      ? timelineState.snapshot.migrations.data
      : []
  );

  const selectedRow = $derived(
    timelineState.snapshot.selectedMigrationId
      ? (migrations.find((m) => m.id === timelineState.snapshot.selectedMigrationId) ?? null)
      : null
  );

  const detailModalTitle = $derived(
    selectedRow ? `${selectedRow.version} · ${selectedRow.label}` : "Migration detail"
  );

  const detailApprovalWidget = $derived(
    // Write actions need a writable connection: on read-only connections
    // the tab falls back to the status headline instead of offering
    // request/review buttons that would only 403.
    currentUserId && selectedRow && !isReadOnly
      ? {
          currentUserId,
          // Row risk uses the normal/elevated/high/critical taxonomy, not
          // the policy taxonomy the widget takes — pass null rather than
          // invent a mapping. The row badge already shows the row level.
          riskLevel: null,
          members,
          fetchers: approvalWidgetFetchers,
          classifyFailure: (f: Parameters<typeof api.engine.migrations.classifyFailure>[0]) =>
            api.engine.migrations.classifyFailure(f),
          migrationLabel: selectedRow.label,
          migrationVersion: selectedRow.version,
        }
      : undefined
  );

  const ACTION_LABELS: Readonly<Record<TimelineRowAction, string>> = {
    open_detail: "Open detail",
    apply: "Apply",
    rollback: "Rollback",
    delete: "Delete",
    export: "Export as Alembic",
    open_conflict: "Open conflict panel",
    split: "Split",
    request_approval: "Request approval",
  };

  function visibleActions(row: MigrationResponse): TimelineActionDescriptor[] {
    return timelineState.actionsForRow(row).filter((a) => a.visible);
  }

  function statusPillLabel(row: MigrationResponse): string {
    const status = row.status ?? row.derived_status ?? timelineRowStatus(row);
    return status;
  }

  // Row targeted by the currently open mutation modal. Kept separate from
  // `selectedMigrationId` (the detail panel) so a user can review the panel
  // and act on a different row without losing context.
  let applyModalMigration: MigrationResponse | null = $state(null);
  let rollbackModalMigration: MigrationResponse | null = $state(null);
  let deleteModalMigration: MigrationResponse | null = $state(null);
  let applyAllModalOpen = $state(false);

  // Pending, non-archived batch — the review list mirrors the § 4.7.2 rule
  // that apply-all runs the active series' pending set in execution order.
  const pendingBatch = $derived(
    migrations.filter(
      (m) =>
        !m.applied &&
        !m.rolled_back_at &&
        !m.is_archived_series &&
        (m.execution_status ?? "pending") === "pending"
    )
  );
  const canOpenApplyAll = $derived(
    pendingBatch.length > 0 &&
      !timelineState.snapshot.gates.applying &&
      !timelineState.snapshot.gates.isReadOnly &&
      !timelineState.snapshot.gates.baselineRequired &&
      (viewerRole === "admin" || viewerRole === "owner")
  );

  function handleRowActionClick(row: MigrationResponse, action: TimelineRowAction) {
    if (action === "apply") {
      applyModalMigration = row;
      return;
    }
    if (action === "rollback") {
      rollbackModalMigration = row;
      return;
    }
    if (action === "delete") {
      deleteModalMigration = row;
      return;
    }
    if (action === "export") {
      void rowExportAction.run(connId, row.id);
      return;
    }
    // Split and request-approval modals arrive in later todo tasks (17, 19).
    // Falling through to the detail panel keeps the row menu useful in the
    // meantime.
    if (action === "open_detail" || action === "open_conflict") {
      timelineState.selectMigration(row.id);
      return;
    }
    timelineState.selectMigration(row.id);
  }

  function exportStatusForRow(row: MigrationResponse): "loading" | "error" | null {
    const phase = rowExportAction.snapshot.phase;
    if (phase.kind === "loading" && phase.migrationId === row.id) return "loading";
    if (phase.kind === "error" && phase.migrationId === row.id) return "error";
    return null;
  }

  function refreshAfterSchemaMutation(updated: MigrationResponse) {
    timelineState.replaceMigration(updated);
    // Apply/rollback docs both require "refetch timeline" on 200 alongside
    // the local splice — the returned row alone can't reflect predecessor
    // counts or derived statuses that shifted for other rows.
    timelineState.refresh();
    // Bump per-connection schema-epoch so /tables, /extensions, and other
    // read-once loaders know to refetch. Apply/rollback are the two events
    // documented as changing the live schema.
    schemaEpoch.bump(connId);
  }

  function handleApplySuccess(updated: MigrationResponse) {
    refreshAfterSchemaMutation(updated);
    applyModalMigration = null;
  }

  function handleRollbackSuccess(updated: MigrationResponse) {
    refreshAfterSchemaMutation(updated);
    rollbackModalMigration = null;
  }

  function handleDeleteSuccess(deletedId: string) {
    timelineState.removeMigration(deletedId);
    timelineState.refresh();
    deleteModalMigration = null;
  }

  function handleApplyAllSuccess(applied: MigrationResponse[]) {
    for (const row of applied) timelineState.replaceMigration(row);
    // Doc: "On 200, update all returned migrations and refetch." The batch
    // splices reflect only the applied rows; the refetch picks up derived
    // status shifts on any pending rows the batch touched indirectly.
    timelineState.refresh();
    schemaEpoch.bump(connId);
    applyAllModalOpen = false;
  }
</script>

<svelte:head>
  <title>Migrations — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="mig-page">
  <header class="mig-page__header">
    <div class="mig-page__title-row">
      <h1>Migrations</h1>
      {#if timelineState.snapshot.refreshing}
        <span class="mig-page__refreshing" aria-live="polite">Refreshing…</span>
      {/if}
      <div class="mig-page__actions">
        <button
          type="button"
          class="btn btn-primary"
          disabled={!canOpenApplyAll}
          title={!canOpenApplyAll && pendingBatch.length === 0
            ? "No pending migrations to apply."
            : undefined}
          onclick={() => (applyAllModalOpen = true)}
        >
          Apply all pending ({pendingBatch.length})
        </button>
      </div>
    </div>
    <p class="mig-page__hint">
      Timeline of migrations for <code>{conn?.name ?? connId}</code>.
    </p>

    {#if timelineState.snapshot.gates.applying}
      <div class="mig-page__banner mig-page__banner--warning" role="status">
        Another migration is applying on this connection. Apply and rollback are paused until it
        settles.
      </div>
    {/if}

    {#if timelineState.snapshot.conflicts.status === "loaded"}
      {@const cs = timelineState.snapshot.conflicts.data}
      {#if cs.conflicted_count > 0 || cs.has_divergent_heads}
        <!-- Doc: GET /conflicts populates a "conflict overview panel"; the
             conflicted_count drives the badge and resolution_options feeds
             the strategy dropdown further down (via the mounted conflict
             panel). Rendered inline on the timeline so users see the state
             of the connection before opening any single row. -->
        <div
          class="mig-page__banner mig-page__banner--conflict"
          role="alert"
          data-testid="conflicts-overview"
        >
          <span class="mig-page__banner-badge">{cs.conflicted_count}</span>
          <div class="mig-page__banner-body">
            <p class="mig-page__banner-title">
              {cs.summary ||
                `${cs.conflicted_count} of ${cs.pending_count} pending have conflicts.`}
            </p>
            {#if cs.has_divergent_heads}
              <p class="mig-page__banner-sub">
                Divergent heads detected{cs.divergent_head_versions.length > 0
                  ? `: ${cs.divergent_head_versions.join(", ")}`
                  : ""}.
              </p>
            {/if}
            {#if cs.resolution_options.length > 0}
              <p class="mig-page__banner-sub">
                Available strategies: {cs.resolution_options.join(", ")}.
              </p>
            {/if}
          </div>
        </div>
      {/if}
    {/if}

    {#if timelineState.snapshot.migrations.status === "error" && timelineState.snapshot.migrations.failureType === "insufficient_role"}
      <div class="mig-page__banner mig-page__banner--error" role="alert">
        You don't have access to view migrations on this connection.
      </div>
    {:else if timelineState.snapshot.migrations.status === "error" && timelineState.snapshot.migrations.failureType === "connection_not_found"}
      <div class="mig-page__banner mig-page__banner--error" role="alert">
        This connection no longer exists.
      </div>
    {:else if timelineState.snapshot.migrations.status === "error"}
      <div class="mig-page__banner mig-page__banner--error" role="alert">
        Failed to load migrations: {timelineState.snapshot.migrations.message}
      </div>
    {/if}
  </header>

  <section class="mig-page__timeline" aria-label="Migrations timeline">
    {#if timelineState.snapshot.loading}
      <div class="mig-page__skeleton" aria-hidden="true">
        {#each Array(4) as _, i (i)}
          <div class="mig-page__skeleton-row"></div>
        {/each}
      </div>
    {:else if timelineState.snapshot.emptyKind === "no_migrations"}
      <div class="mig-page__empty">
        <h2>No migrations yet</h2>
        <p>Save a schema change as a migration, or create one manually.</p>
      </div>
    {:else if timelineState.snapshot.emptyKind === "table_scoped_empty"}
      <div class="mig-page__empty">
        <h2>No migrations touch this table</h2>
        <p>Clear the table filter to see every migration in the connection.</p>
      </div>
    {:else if timelineState.snapshot.emptyKind === "filtered_empty"}
      <div class="mig-page__empty">
        <h2>No migrations match the current filters</h2>
        <p>Adjust or clear a filter to widen the results.</p>
      </div>
    {:else}
      <ul class="mig-page__list">
        {#each migrations as row (row.id)}
          {@const actions = visibleActions(row)}
          <li
            class="mig-page__row"
            class:mig-page__row--selected={timelineState.snapshot.selectedMigrationId === row.id}
          >
            <button
              type="button"
              class="mig-page__row-open"
              onclick={(e) => {
                detailTrigger = e.currentTarget as HTMLElement;
                timelineState.selectMigration(row.id);
              }}
            >
              <span class="mig-page__row-version"><code>{row.version}</code></span>
              <span class="mig-page__row-label">{row.label}</span>
              <span class="mig-page__row-status" data-status={statusPillLabel(row)}>
                {statusPillLabel(row)}
              </span>
              {#if row.has_conflict}
                <span class="mig-page__row-badge mig-page__row-badge--conflict">Conflict</span>
              {/if}
              {#if row.risk_level && row.risk_level !== "normal"}
                <span
                  class="mig-page__row-badge mig-page__row-badge--risk"
                  data-risk={row.risk_level}>{row.risk_level}</span
                >
              {/if}
              {#if row.approval_status && row.approval_status !== "not_required"}
                <span class="mig-page__row-badge mig-page__row-badge--approval">
                  Approval: {row.approval_status}
                </span>
              {/if}
              {#if row.is_archived_series}
                <span class="mig-page__row-badge">Archived series</span>
              {/if}
            </button>
            <div class="mig-page__row-actions" role="group" aria-label="Row actions">
              {#each actions as descriptor (descriptor.action)}
                {@const exportStatus =
                  descriptor.action === "export" ? exportStatusForRow(row) : null}
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  class:mig-page__action--busy={exportStatus === "loading"}
                  class:mig-page__action--error={exportStatus === "error"}
                  disabled={descriptor.disabled || exportStatus === "loading"}
                  title={descriptor.disabledReason ??
                    (exportStatus === "error" ? "Export failed. Click to retry." : undefined)}
                  onclick={() => handleRowActionClick(row, descriptor.action)}
                >
                  {#if exportStatus === "loading"}
                    Exporting…
                  {:else if exportStatus === "error"}
                    Retry export
                  {:else}
                    {ACTION_LABELS[descriptor.action]}
                  {/if}
                </button>
              {/each}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  {#if applyModalMigration}
    {@const target = applyModalMigration}
    {#key target.id}
      <MigrationApplyConfirmationModal
        connectionId={connId}
        migration={target}
        fetch={(id, migId, body, signal) =>
          api.engine.migrations.apply(id, migId, body, undefined, signal)}
        classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
        viewerIsAdmin={viewerRole === "admin" || viewerRole === "owner"}
        applyLeaseState={target.apply_lease_state ?? null}
        {governanceSettingsHref}
        onSuccess={handleApplySuccess}
        onClose={() => (applyModalMigration = null)}
        onOpenConflicts={() => timelineState.selectMigration(target.id)}
      />
    {/key}
  {/if}

  {#if rollbackModalMigration}
    {@const target = rollbackModalMigration}
    {#key target.id}
      <MigrationRollbackConfirmationModal
        connectionId={connId}
        migration={target}
        fetch={(id, migId, signal) => api.engine.migrations.rollback(id, migId, undefined, signal)}
        classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
        applyLeaseState={target.apply_lease_state ?? null}
        onSuccess={handleRollbackSuccess}
        onClose={() => (rollbackModalMigration = null)}
      />
    {/key}
  {/if}

  {#if applyAllModalOpen && pendingBatch.length > 0}
    {#key pendingBatch.map((m) => m.id).join(",")}
      <MigrationApplyAllReviewModal
        connectionId={connId}
        migrations={pendingBatch}
        fetch={(id, body, signal) => api.engine.migrations.applyAll(id, body, undefined, signal)}
        classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
        viewerIsAdmin={viewerRole === "admin" || viewerRole === "owner"}
        applyLeaseState={null}
        {governanceSettingsHref}
        onSuccess={handleApplyAllSuccess}
        onClose={() => (applyAllModalOpen = false)}
      />
    {/key}
  {/if}

  {#if deleteModalMigration}
    {@const target = deleteModalMigration}
    {#key target.id}
      <MigrationDeleteConfirmationModal
        connectionId={connId}
        migration={target}
        fetch={(id, migId, signal) => api.engine.migrations.delete(id, migId, undefined, signal)}
        classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
        onSuccess={handleDeleteSuccess}
        onClose={() => (deleteModalMigration = null)}
      />
    {/key}
  {/if}

  {#if timelineState.snapshot.selectedMigrationId}
    {@const selectedId = timelineState.snapshot.selectedMigrationId}
    <Modal title={detailModalTitle} size="xl" onclose={handleCloseDetail}>
      {#snippet body()}
        <MigrationDetailPanel
          connectionId={connId}
          migrationId={selectedId}
          fetchers={detailFetchers}
          {conflictPanelFetchers}
          {conflictResolutionOptions}
          approvalWidget={detailApprovalWidget}
          detailHref={`/w/${slug}/connections/${connId}/migrations/${selectedId}`}
          onConflictResolved={handleConflictResolved}
          onConflictSplit={handleConflictSplit}
          onConflictRenameApplied={handleConflictRenameApplied}
        />
      {/snippet}
    </Modal>
  {/if}
</div>

<style>
  .mig-page {
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.5rem 2rem;
    max-width: 1200px;
    margin: 0 auto;
    width: 100%;
  }

  .mig-page__header {
    display: grid;
    gap: 0.5rem;
  }

  .mig-page__title-row {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
  }

  .mig-page__actions {
    margin-left: auto;
    display: flex;
    gap: 0.5rem;
  }

  .mig-page__title-row h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .mig-page__refreshing {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .mig-page__hint {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .mig-page__banner {
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-md, 8px);
    font-size: 0.8125rem;
    border: 1px solid var(--border);
  }

  .mig-page__banner--warning {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .mig-page__banner--error {
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
    border-color: var(--error);
    color: var(--error);
  }

  .mig-page__banner--conflict {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    background: color-mix(in oklab, var(--warning) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    color: var(--text-primary);
  }

  .mig-page__banner-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.75rem;
    height: 1.75rem;
    padding: 0 0.5rem;
    border-radius: 999px;
    background: var(--warning);
    color: #fff;
    font-weight: 700;
    font-size: 0.8125rem;
    flex-shrink: 0;
  }

  .mig-page__banner-body {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }

  .mig-page__banner-title {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .mig-page__banner-sub {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .mig-page__timeline {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.5rem;
  }

  .mig-page__skeleton {
    display: grid;
    gap: 0.375rem;
  }

  .mig-page__skeleton-row {
    height: 40px;
    border-radius: 6px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 0%,
      var(--border) 50%,
      var(--surface-subtle) 100%
    );
    background-size: 200% 100%;
    animation: skeleton-shimmer 1.4s infinite;
  }

  @keyframes skeleton-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  .mig-page__empty {
    padding: 2rem;
    text-align: center;
    color: var(--text-secondary);
  }

  .mig-page__empty h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
    color: var(--text-primary);
  }

  .mig-page__list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.25rem;
  }

  .mig-page__row {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem;
    border-radius: 6px;
    border: 1px solid transparent;
  }

  .mig-page__row:hover,
  .mig-page__row--selected {
    background: var(--surface-subtle);
    border-color: var(--border);
  }

  .mig-page__row-open {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: none;
    border: none;
    text-align: left;
    padding: 0.25rem;
    cursor: pointer;
    color: inherit;
    font: inherit;
    min-width: 0;
    flex-wrap: wrap;
  }

  .mig-page__row-version code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .mig-page__row-label {
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mig-page__row-status {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .mig-page__row-status[data-status="applied"] {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .mig-page__row-status[data-status="failed"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .mig-page__row-status[data-status="rolled_back"] {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .mig-page__row-badge {
    font-size: 0.6875rem;
    padding: 2px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
  }

  .mig-page__row-badge--conflict {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .mig-page__row-badge--risk[data-risk="high"],
  .mig-page__row-badge--risk[data-risk="critical"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .mig-page__row-actions {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
  }

  /* Row-action export states — base visuals from canonical .btn-secondary (src/app.css). */
  .mig-page__action--busy {
    color: var(--text-muted);
  }

  .mig-page__action--error {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
</style>
