<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type {
    ApiFailure,
    MigrationApprovalPolicyRiskLevel,
    MigrationApprovalStatusResponse,
    MigrationConflictDiffResponse,
    MigrationResponse,
    TeamsWorkspaceMember,
  } from "$lib/api/types";
  import {
    DETAIL_PANEL_TABS,
    createMigrationDetailState,
    type DetailFetchers,
    type DetailPanelTab,
    type LoadStatus,
    type MigrationDetailSnapshot,
  } from "$lib/stores/migrations/detail-state.svelte";
  import {
    createMigrationExportAction,
    type MigrationExportAdapters,
    type MigrationExportClassify,
    type MigrationExportFetcher,
  } from "$lib/stores/migrations/export-action.svelte";
  import type { ApprovalWidgetFetchers } from "$lib/stores/migrations/approval-widget-state.svelte";
  import type { ConflictPanelFetchers } from "$lib/stores/migrations/conflict-panel-state.svelte";
  import type { MigrationSplitResponse, ResolveMigrationResponse } from "$lib/api/types";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";
  import MigrationApprovalWidget from "./MigrationApprovalWidget.svelte";
  import MigrationConflictPanel from "./MigrationConflictPanel.svelte";

  /**
   * Bundle of dependencies the embedded approval widget needs — kept as one
   * optional prop so callers thread a single object instead of a scatter of
   * loose props. Absent when the caller (e.g. the timeline slide-in) does not
   * yet plumb the workspace-members store; the panel then falls back to the
   * status headline it always rendered.
   */
  export interface DetailApprovalWidgetContext {
    currentUserId: string;
    riskLevel: MigrationApprovalPolicyRiskLevel | null;
    members: readonly TeamsWorkspaceMember[];
    selfApprovalAllowed?: boolean;
    fetchers: ApprovalWidgetFetchers;
    classifyFailure: (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
    migrationLabel?: string;
    migrationVersion?: string;
  }

  interface Props {
    connectionId: string;
    /** Selected migration id. Passing null closes the panel body. */
    migrationId: string | null;
    fetchers: DetailFetchers;
    initialTab?: DetailPanelTab;
    /**
     * Optional consumer hook for snapshot changes — timeline uses this to
     * reflect load state on the row without threading state back through the API.
     */
    onSnapshot?: (snapshot: MigrationDetailSnapshot) => void;
    /**
     * Optional DOM seam override for the export download side-effect. Tests
     * and SSR-adjacent hosts inject a stub; default resolves to browser globals.
     */
    exportAdapters?: MigrationExportAdapters;
    /**
     * Optional narrowed classifier for the export action. Falls back to the
     * DetailFetchers classifier, which returns MigrationFailureType (already a
     * subset of MigrationRecoveryKey | "not_found").
     */
    classifyExportFailure?: MigrationExportClassify;
    /**
     * Optional context for the embedded approval widget. When provided, the
     * approvals tab renders the full widget (request/review/cancel/comments);
     * when absent it falls back to the status headline.
     */
    approvalWidget?: DetailApprovalWidgetContext;
    /**
     * Optional fetcher bundle that turns the "conflicts" tab into the full
     * MigrationConflictPanel (diff/explain/rename/split/resolve). Absent when
     * the caller isn't ready to plumb the panel yet — the tab then falls back
     * to a minimal diff summary. Wire via `createConflictPanelFetchersFromApi`.
     */
    conflictPanelFetchers?: ConflictPanelFetchers;
    /**
     * Strategies the effective conflict analysis says are available. Sourced
     * from `/conflicts` on the timeline page; on standalone routes callers
     * either pass their own snapshot or omit (the panel then falls back to the
     * full strategy set).
     */
    conflictResolutionOptions?: readonly import("$lib/api/types").MigrationConflictStrategy[];
    /**
     * Fires when a resolve / split / rename-apply lands 200. Callers wire this
     * to a timeline refresh (and, when a split renames a migration id out from
     * under the panel, an outer navigation).
     */
    onConflictResolved?: (result: ResolveMigrationResponse) => void;
    onConflictSplit?: (result: MigrationSplitResponse) => void;
    onConflictRenameApplied?: (migration: MigrationResponse) => void;
  }

  let {
    connectionId,
    migrationId,
    fetchers,
    initialTab = "overview",
    onSnapshot,
    exportAdapters,
    classifyExportFailure,
    approvalWidget,
    conflictPanelFetchers,
    conflictResolutionOptions,
    onConflictResolved,
    onConflictSplit,
    onConflictRenameApplied,
  }: Props = $props();

  const DEFAULT_CONFLICT_STRATEGIES = [
    "accept",
    "rebase",
    "skip",
    "squash",
    "split",
    "convert_to_rename",
  ] as const;

  // Panel is mounted per connection; caller remounts via {#key connectionId}
  // if the connection identity ever changes.
  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialFetchers = fetchers;
  // svelte-ignore state_referenced_locally
  const initialTabValue = initialTab;

  const state = createMigrationDetailState({
    connectionId: initialConnectionId,
    fetchers: initialFetchers,
    initialTab: initialTabValue,
  });

  // Export owns its own state/download side-effect so the detail panel's core
  // load slots (§ 4.2.1) stay unaffected by a failed download attempt.
  const exportFetcher: MigrationExportFetcher = (id, migId, signal) =>
    initialFetchers.export(id, migId, signal);
  // svelte-ignore state_referenced_locally
  const initialExportAdapters = exportAdapters;
  // svelte-ignore state_referenced_locally
  const initialExportClassify = classifyExportFailure;
  const exportClassify: MigrationExportClassify =
    initialExportClassify ??
    ((failure) => initialFetchers.classifyFailure(failure) as ReturnType<MigrationExportClassify>);
  const exportAction = createMigrationExportAction({
    fetch: exportFetcher,
    classifyFailure: exportClassify,
    adapters: initialExportAdapters,
  });

  $effect(() => {
    const next = migrationId;
    untrack(() => {
      state.selectMigration(next);
      exportAction.reset();
    });
  });

  $effect(() => {
    const snapshot = state.snapshot;
    untrack(() => onSnapshot?.(snapshot));
  });

  onDestroy(() => {
    state.dispose();
    exportAction.dispose();
  });

  function triggerExport() {
    if (!state.snapshot.migrationId) return;
    void exportAction.run(connectionId, state.snapshot.migrationId);
  }

  function statusLabel<T>(load: LoadStatus<T>): string {
    switch (load.status) {
      case "idle":
        return "";
      case "loading":
        return "Loading…";
      case "loaded":
        return "";
      case "not_found":
        return "Not found";
      case "error":
        return load.message;
    }
  }

  function splitStatements(upSql: string | null | undefined): string[] {
    if (!upSql) return [];
    return upSql
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }

  function splitStatementCount(upSql: string | null | undefined): number {
    return splitStatements(upSql).length;
  }

  function conflictDiffWarnings(diff: MigrationConflictDiffResponse): string[] {
    const warnings: string[] = [];
    if (!diff.projection_complete) warnings.push("Projection incomplete");
    if (diff.unsupported_sql_fragments.length > 0) {
      warnings.push(`${diff.unsupported_sql_fragments.length} unsupported SQL fragment(s)`);
    }
    return warnings;
  }

  function approvalHeadline(status: MigrationApprovalStatusResponse): string {
    if (!status.approval_required) return "Approval not required";
    return `Approval ${status.status} (${status.received_approvals}/${status.required_approvals})`;
  }

  function migrationHeadline(m: MigrationResponse): string {
    return `${m.version} · ${m.label}`;
  }
</script>

<section class="detail-panel" aria-label="Migration detail" data-tab={state.snapshot.tab}>
  <header class="detail-panel__header">
    {#if state.snapshot.migration.status === "loaded"}
      <h2 class="detail-panel__title">{migrationHeadline(state.snapshot.migration.data)}</h2>
    {:else if state.snapshot.migration.status === "loading"}
      <h2 class="detail-panel__title detail-panel__title--placeholder">Loading migration…</h2>
    {:else if state.snapshot.migration.status === "not_found"}
      <h2 class="detail-panel__title detail-panel__title--error">Migration not found</h2>
    {:else if state.snapshot.migration.status === "error"}
      <h2 class="detail-panel__title detail-panel__title--error">
        {state.snapshot.migration.message}
      </h2>
    {:else}
      <h2 class="detail-panel__title detail-panel__title--placeholder">Select a migration</h2>
    {/if}

    <nav class="detail-panel__tabs" aria-label="Migration detail tabs">
      {#each DETAIL_PANEL_TABS as tab (tab)}
        <button
          type="button"
          class="detail-panel__tab"
          class:detail-panel__tab--active={state.snapshot.tab === tab}
          aria-pressed={state.snapshot.tab === tab}
          onclick={() => state.setTab(tab)}
        >
          {tab}
        </button>
      {/each}
    </nav>
  </header>

  {#if state.snapshot.migrationId && state.snapshot.migration.status === "not_found"}
    <div class="detail-panel__body detail-panel__body--empty">
      <p>The migration you tried to open no longer exists. Refresh the timeline.</p>
    </div>
  {:else if !state.snapshot.migrationId}
    <div class="detail-panel__body detail-panel__body--empty">
      <p>Select a migration to see its detail.</p>
    </div>
  {:else if state.snapshot.tab === "overview"}
    <div class="detail-panel__body">
      {#if state.snapshot.migration.status === "loaded"}
        {@const detail = state.snapshot.migration.data}
        <dl class="detail-panel__meta">
          <div>
            <dt>Status</dt>
            <dd>{detail.status}</dd>
          </div>
          <div>
            <dt>Version</dt>
            <dd><code>{detail.version}</code></dd>
          </div>
          <div>
            <dt>Series</dt>
            <dd><code>{detail.series_id ?? "—"}</code></dd>
          </div>
          {#if (detail.pending_predecessor_count ?? 0) > 0}
            {@const n = detail.pending_predecessor_count ?? 0}
            <div data-testid="detail-pending-predecessors">
              <dt>Predecessors</dt>
              <dd>
                Waiting on {n}
                {n === 1 ? "predecessor" : "predecessors"}
              </dd>
            </div>
          {/if}
        </dl>
        <div class="detail-panel__actions">
          <button
            type="button"
            class="detail-panel__export"
            disabled={exportAction.snapshot.phase.kind === "loading"}
            onclick={triggerExport}
          >
            Export as Alembic
          </button>
          {#if exportAction.snapshot.phase.kind === "loading"}
            <span class="detail-panel__hint" aria-live="polite">Preparing download…</span>
          {:else if exportAction.snapshot.phase.kind === "success"}
            <span class="detail-panel__hint" aria-live="polite">
              Downloaded {exportAction.snapshot.phase.filename}
            </span>
          {:else if exportAction.snapshot.phase.kind === "error"}
            <span class="detail-panel__error-inline" role="alert">
              Export failed ({exportAction.snapshot.phase.failureType}).
              <button type="button" class="detail-panel__link-action" onclick={triggerExport}>
                Retry
              </button>
            </span>
          {/if}
        </div>
      {:else}
        <p class="detail-panel__hint">{statusLabel(state.snapshot.migration)}</p>
      {/if}
    </div>
  {:else if state.snapshot.tab === "sql"}
    <div class="detail-panel__body">
      {#if state.snapshot.migration.status === "loaded"}
        {@const sqlText = state.snapshot.migration.data.up_sql ?? ""}
        {#if sqlText}
          <pre class="detail-panel__sql"><code>{sqlText}</code></pre>
        {:else}
          <p class="detail-panel__hint">No SQL body returned for this migration.</p>
        {/if}
      {:else}
        <p class="detail-panel__hint">{statusLabel(state.snapshot.migration)}</p>
      {/if}
    </div>
  {:else if state.snapshot.tab === "conflicts"}
    <div class="detail-panel__body">
      {#if conflictPanelFetchers && migrationId && state.snapshot.migration.status === "loaded"}
        {@const mig = state.snapshot.migration.data}
        <MigrationConflictPanel
          {connectionId}
          {migrationId}
          fetchers={conflictPanelFetchers}
          resolutionOptions={conflictResolutionOptions ?? DEFAULT_CONFLICT_STRATEGIES}
          statementCount={splitStatementCount(mig.up_sql)}
          affectedObjects={mig.affected_objects ?? []}
          statements={splitStatements(mig.up_sql)}
          onResolveSuccess={onConflictResolved}
          onSplitSuccess={onConflictSplit}
          onRenameApplySuccess={onConflictRenameApplied}
        />
      {:else if state.snapshot.conflictDiff.status === "loaded"}
        <!-- Fallback: caller has not plumbed the conflict panel yet. Show the
             minimal diff summary the panel used to render standalone. -->
        {@const warnings = conflictDiffWarnings(state.snapshot.conflictDiff.data)}
        {#if warnings.length > 0}
          <ul class="detail-panel__warnings">
            {#each warnings as warning (warning)}
              <li>{warning}</li>
            {/each}
          </ul>
        {/if}
        <p class="detail-panel__hint">
          {state.snapshot.conflictDiff.data.conflicts_by_object.length} conflict object(s).
        </p>
      {:else if state.snapshot.conflictDiff.status === "loading"}
        <p class="detail-panel__hint">Computing conflict diff…</p>
      {:else if state.snapshot.conflictDiff.status === "error"}
        <p class="detail-panel__error-inline">{state.snapshot.conflictDiff.message}</p>
      {/if}
    </div>
  {:else if state.snapshot.tab === "approvals"}
    <div class="detail-panel__body">
      {#if approvalWidget && migrationId}
        {#key migrationId}
          <MigrationApprovalWidget
            {connectionId}
            {migrationId}
            currentUserId={approvalWidget.currentUserId}
            riskLevel={approvalWidget.riskLevel}
            fetchers={approvalWidget.fetchers}
            selfApprovalAllowed={approvalWidget.selfApprovalAllowed ?? false}
            members={approvalWidget.members}
            classifyFailure={approvalWidget.classifyFailure}
            migrationLabel={approvalWidget.migrationLabel}
            migrationVersion={approvalWidget.migrationVersion}
          />
        {/key}
      {:else if state.snapshot.approval.status === "loaded"}
        <p>{approvalHeadline(state.snapshot.approval.data)}</p>
      {:else}
        <p class="detail-panel__hint">{statusLabel(state.snapshot.approval)}</p>
      {/if}
    </div>
  {:else if state.snapshot.tab === "events"}
    <div class="detail-panel__body">
      {#if state.snapshot.events.status === "loaded"}
        <p class="detail-panel__hint">
          {state.snapshot.events.data.items.length} event(s).
        </p>
      {:else if state.snapshot.events.status === "loading"}
        <p class="detail-panel__hint">Loading events…</p>
      {:else if state.snapshot.events.status === "error"}
        <p class="detail-panel__error-inline">{state.snapshot.events.message}</p>
      {:else}
        <p class="detail-panel__hint">Events not available.</p>
      {/if}
    </div>
  {/if}
</section>

<style>
  .detail-panel {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    background: var(--surface);
    display: grid;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
  }

  .detail-panel__header {
    display: grid;
    gap: 0.5rem;
    border-bottom: 1px solid var(--border);
    padding-bottom: 0.75rem;
  }

  .detail-panel__title {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 800;
  }

  .detail-panel__title--placeholder {
    color: var(--text-muted);
    font-weight: 600;
  }

  .detail-panel__title--error {
    color: var(--error);
  }

  .detail-panel__tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .detail-panel__tab {
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface-subtle);
    color: var(--text-secondary);
    padding: 0.125rem 0.625rem;
    font-size: 0.75rem;
    text-transform: capitalize;
    cursor: pointer;
  }

  .detail-panel__tab--active {
    background: var(--brand-subtle, var(--surface));
    color: var(--text-primary);
    border-color: var(--brand, var(--border));
  }

  .detail-panel__body {
    display: grid;
    gap: 0.5rem;
  }

  .detail-panel__body--empty {
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .detail-panel__meta {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.5rem;
    margin: 0;
  }

  .detail-panel__meta dt {
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .detail-panel__meta dd {
    margin: 0.125rem 0 0;
    font-size: 0.8125rem;
  }

  .detail-panel__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .detail-panel__hint {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .detail-panel__error-inline {
    color: var(--error);
    font-size: 0.75rem;
    display: inline-flex;
    align-items: baseline;
    gap: 0.375rem;
  }

  .detail-panel__export:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .detail-panel__link-action {
    background: none;
    border: none;
    padding: 0;
    color: inherit;
    text-decoration: underline;
    cursor: pointer;
    font: inherit;
  }

  .detail-panel__warnings {
    margin: 0;
    padding-left: 1.125rem;
    color: var(--warning);
    font-size: 0.75rem;
  }

  .detail-panel__sql {
    margin: 0;
    padding: 0.5rem 0.625rem;
    border-radius: 8px;
    background: var(--surface-subtle);
    color: var(--text-primary);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    white-space: pre-wrap;
    overflow-x: auto;
  }
</style>
