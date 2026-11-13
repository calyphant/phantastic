<script lang="ts">
  import type {
    MigrationSeriesCompareResponse,
    MigrationSeriesResponse,
    MigrationSimulationRequest,
  } from "#lib/api/types.ts";
  import type { SeriesCompareCacheEntry } from "#lib/stores/migrations/series-state.svelte.ts";
  import type { SimulationFetcher } from "#lib/stores/migrations/simulation-preview-state.svelte.ts";
  import MigrationSeriesComparePanel from "#lib/components/migrations/MigrationSeriesComparePanel.svelte";
  import MigrationSimulationPreviewPanel from "#lib/components/migrations/MigrationSimulationPreviewPanel.svelte";

  /**
   * Right pane: operate on the selected series. Header with status pills +
   * counts, guarded action buttons (edit / activate / archive / restore /
   * timeline), then the compare → simulate → rebase/merge flow. Compare and
   * simulate are the existing panels reused as-is; this component only owns
   * the operate layout and the disabled-reason gating.
   */

  interface Props {
    series: MigrationSeriesResponse | null;
    /**
     * Strip the panel's own card chrome (background/border/padding) for
     * embedding inside a host that already provides a surface — e.g. the
     * shared ui/Modal dialog. Off by default.
     */
    bare?: boolean;
    /** True while the selected series detail is still fetching. */
    selectedLoading: boolean;
    selectedError: { message: string; onRetry: () => void } | null;
    isActiveSeries: boolean;
    /** Backend/user gate: read-only connection or a series operation in flight. */
    blockedReason: string | null;
    /** Series-level gate: non-active series are read-only for writes. */
    seriesReadOnlyReason: string | null;
    compareTargets: MigrationSeriesResponse[];
    compareTargetId: string | null;
    compareEntry: SeriesCompareCacheEntry | null;
    operationLocked: boolean;
    compareReadOnly: boolean;
    timelineHref: string;
    simulateFetch: SimulationFetcher;
    initialSimFilters?: MigrationSimulationRequest;
    /**
     * Forwards the simulation panel's running transitions so a host wrapping
     * this panel in a dialog can lock dismiss while a run is in flight.
     */
    onSimRunningChange?: (running: boolean) => void;
    onSelectCompareTarget: (targetSeriesId: string | null) => void;
    onRefreshCompare: () => void;
    onRebase: (target: MigrationSeriesResponse, compare: MigrationSeriesCompareResponse) => void;
    onMerge: (target: MigrationSeriesResponse, compare: MigrationSeriesCompareResponse) => void;
    onEdit: () => void;
    onActivate: () => void;
    onArchive: () => void;
    onRestore: () => void;
  }

  let {
    series,
    bare = false,
    selectedLoading,
    selectedError,
    isActiveSeries,
    blockedReason,
    seriesReadOnlyReason,
    compareTargets,
    compareTargetId,
    compareEntry,
    operationLocked,
    compareReadOnly,
    timelineHref,
    simulateFetch,
    initialSimFilters,
    onSimRunningChange,
    onSelectCompareTarget,
    onRefreshCompare,
    onRebase,
    onMerge,
    onEdit,
    onActivate,
    onArchive,
    onRestore,
  }: Props = $props();

  const RELATIVE_TIME = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

  function formatLastActivity(iso: string | null): string | null {
    if (!iso) return null;
    const then = Date.parse(iso);
    if (Number.isNaN(then)) return null;
    const deltaSec = Math.round((then - Date.now()) / 1000);
    const absSec = Math.abs(deltaSec);
    const units: readonly [Intl.RelativeTimeFormatUnit, number][] = [
      ["year", 60 * 60 * 24 * 365],
      ["month", 60 * 60 * 24 * 30],
      ["week", 60 * 60 * 24 * 7],
      ["day", 60 * 60 * 24],
      ["hour", 60 * 60],
      ["minute", 60],
      ["second", 1],
    ];
    for (const [unit, unitSec] of units) {
      if (absSec >= unitSec || unit === "second") {
        return RELATIVE_TIME.format(Math.round(deltaSec / unitSec), unit);
      }
    }
    return null;
  }
</script>

<aside class="operate" class:operate--bare={bare} aria-label="Operate on selected series">
  {#if series === null && selectedLoading}
    <div class="operate__state" role="status" aria-label="Loading series details">
      <div class="skeleton operate__skel-title"></div>
      <div class="skeleton operate__skel-row"></div>
      <div class="skeleton operate__skel-row"></div>
    </div>
  {:else if series === null && selectedError}
    <div class="operate__state operate__state--error" role="alert">
      <h2>Couldn't load series details</h2>
      <p>{selectedError.message}</p>
      <button type="button" class="btn btn-secondary btn-sm" onclick={selectedError.onRetry}>
        Retry
      </button>
    </div>
  {:else if series === null}
    <div class="operate__state" role="status">
      <h2>No series selected</h2>
      <p>Pick a lane or a migration card to compare, simulate, and operate.</p>
    </div>
  {:else}
    {@const s = series}
    <header class="operate__header">
      <div class="operate__title-row">
        <h2 class="operate__title">{s.name}</h2>
      </div>
      <div class="operate__pills">
        <span class="badge badge-neutral" data-status={s.status}>{s.status}</span>
        {#if isActiveSeries}
          <span class="badge badge-brand">active</span>
        {/if}
        {#if s.retention_hold}
          <span class="badge badge-warning">retention hold</span>
        {/if}
      </div>
      {#if s.description}
        <p class="operate__desc">{s.description}</p>
      {/if}
      {#if formatLastActivity(s.last_activity_at)}
        <p class="operate__meta">Last activity {formatLastActivity(s.last_activity_at)}</p>
      {/if}
      <dl class="operate__stats">
        <div>
          <dt>Pending</dt>
          <dd>{s.pending_count}</dd>
        </div>
        <div>
          <dt>Applied</dt>
          <dd>{s.applied_count}</dd>
        </div>
        <div class:operate__stat--danger={s.failed_count > 0}>
          <dt>Failed</dt>
          <dd>{s.failed_count}</dd>
        </div>
      </dl>
      {#if blockedReason}
        <p class="operate__blocked" role="status">{blockedReason}</p>
      {/if}
      {#if seriesReadOnlyReason}
        <p class="operate__blocked" role="status">{seriesReadOnlyReason}</p>
      {/if}
    </header>

    <section class="operate__actions" aria-label="Series actions">
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        disabled={blockedReason !== null}
        title={blockedReason ?? undefined}
        onclick={onEdit}
      >
        Edit
      </button>
      {#if !s.is_active}
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          disabled={blockedReason !== null || seriesReadOnlyReason !== null}
          title={blockedReason ?? seriesReadOnlyReason ?? undefined}
          onclick={onActivate}
        >
          Activate
        </button>
      {/if}
      {#if s.status === "archived"}
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          disabled={blockedReason !== null}
          title={blockedReason ?? undefined}
          onclick={onRestore}
        >
          Restore
        </button>
      {:else if !s.is_active}
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          disabled={blockedReason !== null || seriesReadOnlyReason !== null}
          title={blockedReason ?? seriesReadOnlyReason ?? undefined}
          onclick={onArchive}
        >
          Archive
        </button>
      {/if}
      <a class="btn btn-ghost btn-sm" href={timelineHref}> Open timeline </a>
    </section>

    <MigrationSeriesComparePanel
      sourceSeries={s}
      availableTargets={compareTargets}
      entry={compareEntry}
      targetSeriesId={compareTargetId}
      {operationLocked}
      readOnly={compareReadOnly}
      onSelectTarget={onSelectCompareTarget}
      onRefresh={onRefreshCompare}
      {onRebase}
      {onMerge}
    />

    <MigrationSimulationPreviewPanel
      connectionId={s.connection_id}
      series={s}
      fetch={simulateFetch}
      initialFilters={initialSimFilters}
      onRunningChange={onSimRunningChange}
    />
  {/if}
</aside>

<style>
  .operate {
    display: grid;
    gap: 0.625rem;
    align-content: flex-start;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 0.75rem;
    box-shadow: var(--shadow-sm);
  }

  /* Bare mode: the host (e.g. ui/Modal's dialog surface) already provides
     the card chrome — render just the stacked sections. */
  .operate--bare {
    background: transparent;
    border: none;
    border-radius: 0;
    padding: 0;
    box-shadow: none;
  }

  .operate__state {
    display: grid;
    gap: 0.5rem;
    padding: 1rem;
    text-align: center;
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .operate__state h2 {
    margin: 0;
    font-size: 0.9375rem;
    color: var(--text-primary);
  }

  .operate__state p {
    margin: 0;
  }

  .operate__state--error h2 {
    color: var(--error);
  }

  .operate__skel-title {
    height: 1.25rem;
    width: 60%;
    justify-self: center;
  }

  .operate__skel-row {
    height: 3rem;
  }

  .operate__header {
    display: grid;
    gap: 0.375rem;
  }

  .operate__title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .operate__title {
    margin: 0;
    font-size: 1rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .operate__pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .operate__desc {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .operate__meta {
    margin: 0;
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .operate__stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.375rem;
    margin: 0;
  }

  .operate__stats > div {
    display: grid;
    gap: 2px;
    padding: 4px 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .operate__stats dt {
    font-size: 0.5625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }

  .operate__stats dd {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
  }

  .operate__stat--danger {
    border-color: var(--error-border) !important;
  }

  .operate__stat--danger dd {
    color: var(--error);
  }

  .operate__blocked {
    margin: 0;
    font-size: 0.75rem;
    color: var(--warning);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    padding: 0.375rem 0.5rem;
  }

  .operate__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    padding-bottom: 0.625rem;
    border-bottom: 1px solid var(--border);
  }
</style>
