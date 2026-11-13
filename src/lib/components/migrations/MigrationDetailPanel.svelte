<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type {
    ApiFailure,
    MigrationApprovalPolicyRiskLevel,
    MigrationApprovalStatusResponse,
    MigrationConflictDiffResponse,
    MigrationEventResponse,
    MigrationResponse,
    TeamsWorkspaceMember,
  } from "#lib/api/types.ts";
  import {
    DETAIL_PANEL_TABS,
    createMigrationDetailState,
    type DetailFetchers,
    type DetailPanelTab,
    type LoadStatus,
    type MigrationDetailSnapshot,
  } from "#lib/stores/migrations/detail-state.svelte.ts";
  import {
    createMigrationExportAction,
    type MigrationExportAdapters,
    type MigrationExportClassify,
    type MigrationExportFetcher,
  } from "#lib/stores/migrations/export-action.svelte.ts";
  import type { ApprovalWidgetFetchers } from "#lib/stores/migrations/approval-widget-state.svelte.ts";
  import type { ConflictPanelFetchers } from "#lib/stores/migrations/conflict-panel-state.svelte.ts";
  import type { MigrationSplitResponse, ResolveMigrationResponse } from "#lib/api/types.ts";
  import type { MigrationRecoveryKey } from "#lib/stores/migrations/failure-recovery.ts";
  import MigrationApprovalWidget from "./MigrationApprovalWidget.svelte";
  import MigrationConflictPanel from "./MigrationConflictPanel.svelte";
  import { summarizeValue } from "#lib/utils/simulation-inspect.ts";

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
    conflictResolutionOptions?: readonly import("#lib/api/types.ts").MigrationConflictStrategy[];
    /**
     * Fires when a resolve / split / rename-apply lands 200. Callers wire this
     * to a timeline refresh (and, when a split renames a migration id out from
     * under the panel, an outer navigation).
     */
    onConflictResolved?: (result: ResolveMigrationResponse) => void;
    onConflictSplit?: (result: MigrationSplitResponse) => void;
    onConflictRenameApplied?: (migration: MigrationResponse) => void;
    /**
     * Deep-link to the standalone detail route for this migration. When
     * provided, the header offers an "Open full page" escape hatch for
     * cramped hosts (e.g. the timeline modal).
     */
    detailHref?: string | null;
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
    detailHref,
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

  const detailState = createMigrationDetailState({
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
      detailState.selectMigration(next);
      exportAction.reset();
    });
  });

  $effect(() => {
    const snapshot = detailState.snapshot;
    untrack(() => onSnapshot?.(snapshot));
  });

  let copiedSql = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  onDestroy(() => {
    detailState.dispose();
    exportAction.dispose();
    if (copyTimer) clearTimeout(copyTimer);
  });

  async function copySql(text: string): Promise<void> {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(text);
      copiedSql = true;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copiedSql = false), 1500);
    } catch {
      copiedSql = false;
    }
  }

  function triggerExport() {
    if (!detailState.snapshot.migrationId) return;
    void exportAction.run(connectionId, detailState.snapshot.migrationId);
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

  function formatTimestamp(iso: string | null | undefined): string {
    if (!iso) return "—";
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return iso;
    return at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }

  function statusBadgeOf(m: MigrationResponse): string {
    return m.derived_status ?? m.status;
  }

  function statusBadgeClass(status: string): string {
    switch (status) {
      case "applied":
        return "badge badge-success";
      case "failed":
        return "badge badge-error";
      case "rolled_back":
        return "badge badge-warning";
      default:
        return "badge badge-neutral";
    }
  }

  function riskBadgeClass(risk: string): string {
    switch (risk) {
      case "critical":
      case "high":
        return "badge badge-error";
      case "elevated":
      case "medium":
        return "badge badge-warning";
      default:
        return "badge badge-neutral";
    }
  }

  function isMigrationEvent(item: unknown): item is MigrationEventResponse {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const rec = item as Record<string, unknown>;
    return typeof rec.event_type === "string" && typeof rec.created_at === "string";
  }

  function eventActorLabel(item: MigrationEventResponse): string {
    if (!item.actor_id) return "System";
    return item.actor_id.length > 12 ? `${item.actor_id.slice(0, 12)}…` : item.actor_id;
  }

  function eventSummary(item: MigrationEventResponse): string {
    const payload = item.payload ?? {};
    if (typeof payload.message === "string" && payload.message) {
      return payload.message.length > 160 ? `${payload.message.slice(0, 159)}…` : payload.message;
    }
    return summarizeValue(payload);
  }
</script>

<section class="detail-panel" aria-label="Migration detail" data-tab={detailState.snapshot.tab}>
  <header class="detail-panel__header">
    <div class="detail-panel__title-row">
      {#if detailState.snapshot.migration.status === "loaded"}
        <h2 class="detail-panel__title">
          {migrationHeadline(detailState.snapshot.migration.data)}
        </h2>
      {:else if detailState.snapshot.migration.status === "loading"}
        <h2 class="detail-panel__title detail-panel__title--placeholder">Loading migration…</h2>
      {:else if detailState.snapshot.migration.status === "not_found"}
        <h2 class="detail-panel__title detail-panel__title--error">Migration not found</h2>
      {:else if detailState.snapshot.migration.status === "error"}
        <h2 class="detail-panel__title detail-panel__title--error">
          {detailState.snapshot.migration.message}
        </h2>
      {:else}
        <h2 class="detail-panel__title detail-panel__title--placeholder">Select a migration</h2>
      {/if}
      {#if detailHref && detailState.snapshot.migrationId}
        <a class="detail-panel__full-link" href={detailHref}>Open full page →</a>
      {/if}
    </div>

    <nav class="detail-panel__tabs" aria-label="Migration detail tabs">
      {#each DETAIL_PANEL_TABS as tab (tab)}
        <button
          type="button"
          class="detail-panel__tab"
          class:detail-panel__tab--active={detailState.snapshot.tab === tab}
          aria-pressed={detailState.snapshot.tab === tab}
          onclick={() => detailState.setTab(tab)}
        >
          {tab}
        </button>
      {/each}
    </nav>
  </header>

  {#if detailState.snapshot.migrationId && detailState.snapshot.migration.status === "not_found"}
    <div class="detail-panel__body detail-panel__body--empty">
      <p>The migration you tried to open no longer exists. Refresh the timeline.</p>
    </div>
  {:else if !detailState.snapshot.migrationId}
    <div class="detail-panel__body detail-panel__body--empty">
      <p>Select a migration to see its detail.</p>
    </div>
  {:else if detailState.snapshot.tab === "overview"}
    <div class="detail-panel__body">
      {#if detailState.snapshot.migration.status === "loaded"}
        {@const detail = detailState.snapshot.migration.data}
        {@const affected = detail.affected_objects ?? []}
        {@const badgeStatus = statusBadgeOf(detail)}
        <dl class="detail-panel__meta">
          <div>
            <dt>Status</dt>
            <dd>
              <span class={statusBadgeClass(badgeStatus)}>
                {badgeStatus}
              </span>
              {#if detail.has_conflict}
                <span class="badge badge-warning">Conflict</span>
              {/if}
            </dd>
          </div>
          <div>
            <dt>Version</dt>
            <dd><code>{detail.version}</code></dd>
          </div>
          <div>
            <dt>Series</dt>
            <dd><code>{detail.series_name ?? detail.series_id ?? "—"}</code></dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>
              <time datetime={detail.created_at}>{formatTimestamp(detail.created_at)}</time>
            </dd>
          </div>
          {#if detail.applied_at}
            <div>
              <dt>Applied</dt>
              <dd>
                <time datetime={detail.applied_at}>{formatTimestamp(detail.applied_at)}</time>
              </dd>
            </div>
          {/if}
          {#if detail.rolled_back_at}
            <div>
              <dt>Rolled back</dt>
              <dd>
                <time datetime={detail.rolled_back_at}
                  >{formatTimestamp(detail.rolled_back_at)}</time
                >
              </dd>
            </div>
          {/if}
          {#if detail.generated_by}
            <div>
              <dt>Generated by</dt>
              <dd>{detail.generated_by}</dd>
            </div>
          {/if}
          {#if detail.risk_level}
            <div>
              <dt>Risk</dt>
              <dd>
                <span class={riskBadgeClass(detail.risk_level)}>
                  {detail.risk_level}
                </span>
              </dd>
            </div>
          {/if}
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
        {#if detail.error}
          <p class="detail-panel__error-inline" role="alert">{detail.error}</p>
        {/if}
        {#if affected.length > 0}
          <div class="detail-panel__objects">
            <span class="detail-panel__legend">Affected objects ({affected.length})</span>
            <ul class="detail-panel__chips">
              {#each affected as obj, i (i)}
                <li>
                  <span class="detail-panel__obj-kind">{obj.kind}</span>
                  {#if obj.schema}
                    <code>{obj.schema}.{obj.name}</code>
                  {:else}
                    <code>{obj.name}</code>
                  {/if}
                </li>
              {/each}
            </ul>
          </div>
        {/if}
        <div class="detail-panel__actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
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
        <p class="detail-panel__hint">{statusLabel(detailState.snapshot.migration)}</p>
      {/if}
    </div>
  {:else if detailState.snapshot.tab === "sql"}
    <div class="detail-panel__body">
      {#if detailState.snapshot.migration.status === "loaded"}
        {@const sqlText = detailState.snapshot.migration.data.up_sql ?? ""}
        {@const statements = splitStatements(sqlText)}
        {@const downSql = detailState.snapshot.migration.data.down_sql ?? ""}
        {#if sqlText}
          <div class="detail-panel__sql-head">
            <span class="detail-panel__legend">
              {statements.length} statement{statements.length === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              onclick={() => copySql(sqlText)}
              disabled={copiedSql}
            >
              {copiedSql ? "Copied" : "Copy SQL"}
            </button>
          </div>
          <ol class="detail-panel__statements">
            {#each statements as stmt, i (i)}
              <li>
                <span class="detail-panel__stmt-num" aria-hidden="true">{i + 1}</span>
                <pre class="detail-panel__sql"><code>{stmt};</code></pre>
              </li>
            {/each}
          </ol>
          {#if downSql.trim()}
            <details class="detail-panel__collapsible">
              <summary>Down SQL (used on rollback)</summary>
              <pre class="detail-panel__sql"><code>{downSql}</code></pre>
            </details>
          {/if}
        {:else}
          <p class="detail-panel__hint">No SQL body returned for this migration.</p>
        {/if}
      {:else}
        <p class="detail-panel__hint">{statusLabel(detailState.snapshot.migration)}</p>
      {/if}
    </div>
  {:else if detailState.snapshot.tab === "conflicts"}
    <div class="detail-panel__body">
      {#if conflictPanelFetchers && migrationId && detailState.snapshot.migration.status === "loaded"}
        {@const mig = detailState.snapshot.migration.data}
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
      {:else if detailState.snapshot.conflictDiff.status === "loaded"}
        <!-- Fallback: caller has not plumbed the conflict panel yet. Show the
             minimal diff summary the panel used to render standalone. -->
        {@const warnings = conflictDiffWarnings(detailState.snapshot.conflictDiff.data)}
        {#if warnings.length > 0}
          <ul class="detail-panel__warnings">
            {#each warnings as warning (warning)}
              <li>{warning}</li>
            {/each}
          </ul>
        {/if}
        <p class="detail-panel__hint">
          {detailState.snapshot.conflictDiff.data.conflicts_by_object.length} conflict object(s).
        </p>
      {:else if detailState.snapshot.conflictDiff.status === "loading"}
        <p class="detail-panel__hint">Computing conflict diff…</p>
      {:else if detailState.snapshot.conflictDiff.status === "error"}
        <p class="detail-panel__error-inline">{detailState.snapshot.conflictDiff.message}</p>
      {/if}
    </div>
  {:else if detailState.snapshot.tab === "approvals"}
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
      {:else if detailState.snapshot.approval.status === "loaded"}
        <p>{approvalHeadline(detailState.snapshot.approval.data)}</p>
      {:else}
        <p class="detail-panel__hint">{statusLabel(detailState.snapshot.approval)}</p>
      {/if}
    </div>
  {:else if detailState.snapshot.tab === "events"}
    <div class="detail-panel__body">
      {#if detailState.snapshot.events.status === "loaded"}
        {@const items = detailState.snapshot.events.data.items.filter(isMigrationEvent)}
        {#if items.length === 0}
          <p class="detail-panel__hint">No events recorded for this migration.</p>
        {:else}
          <table class="detail-panel__table">
            <caption class="detail-panel__legend">
              {items.length} event{items.length === 1 ? "" : "s"}
            </caption>
            <thead>
              <tr
                ><th scope="col">Time</th><th scope="col">Event</th><th scope="col">Actor</th><th
                  scope="col">Detail</th
                ></tr
              >
            </thead>
            <tbody>
              {#each items as event (event.id)}
                <tr>
                  <td>
                    <time datetime={event.created_at}>{formatTimestamp(event.created_at)}</time>
                  </td>
                  <td><span class="badge badge-neutral">{event.event_type}</span></td>
                  <td><code>{eventActorLabel(event)}</code></td>
                  <td class="detail-panel__wrap">
                    {#if event.redacted_fields.length > 0}
                      <span
                        class="badge badge-warning"
                        title={`Redacted fields: ${event.redacted_fields.join(", ")}`}
                      >
                        Redacted
                      </span>
                    {/if}
                    {eventSummary(event)}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {:else if detailState.snapshot.events.status === "loading"}
        <p class="detail-panel__hint">Loading events…</p>
      {:else if detailState.snapshot.events.status === "error"}
        <p class="detail-panel__error-inline">{detailState.snapshot.events.message}</p>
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

  .detail-panel__title-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .detail-panel__title-row .detail-panel__title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .detail-panel__full-link {
    flex-shrink: 0;
    font-size: 0.75rem;
    color: var(--brand, var(--text-primary));
    text-underline-offset: 2px;
  }

  .detail-panel__tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .detail-panel__tab {
    font: inherit;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface-subtle);
    color: var(--text-secondary);
    padding: 0.375rem 0.625rem;
    font-size: 0.75rem;
    font-weight: 600;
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

  .detail-panel__meta dd .badge + .badge {
    margin-left: 0.375rem;
  }

  .detail-panel__legend {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .detail-panel__objects {
    display: grid;
    gap: 0.375rem;
  }

  .detail-panel__chips {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .detail-panel__chips li {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 2px 6px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface-subtle);
    font-size: 0.75rem;
  }

  .detail-panel__chips code {
    font-family: var(--font-mono);
    font-size: 0.72rem;
  }

  .detail-panel__obj-kind {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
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

  .detail-panel__sql-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .detail-panel__statements {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.375rem;
  }

  .detail-panel__statements li {
    display: grid;
    grid-template-columns: 1.5rem minmax(0, 1fr);
    gap: 0.375rem;
    align-items: start;
  }

  .detail-panel__stmt-num {
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    text-align: right;
    padding-top: 0.5rem;
  }

  .detail-panel__collapsible summary {
    cursor: pointer;
    font-size: 0.8125rem;
    padding: 0.25rem 0;
    color: var(--text-secondary);
  }

  .detail-panel__table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.75rem;
  }

  .detail-panel__table caption {
    text-align: left;
    padding-bottom: 0.375rem;
  }

  .detail-panel__table th {
    text-align: left;
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    padding: 0.375rem 0.5rem;
    border-bottom: 1px solid var(--border);
  }

  .detail-panel__table td {
    padding: 0.375rem 0.5rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-secondary);
    vertical-align: top;
  }

  .detail-panel__table code {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    color: var(--text-primary);
    word-break: break-word;
  }

  .detail-panel__table time {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .detail-panel__wrap {
    word-break: break-word;
  }
</style>
