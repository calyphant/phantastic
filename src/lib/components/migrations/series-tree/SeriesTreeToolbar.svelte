<script lang="ts">
  import type { MigrationSeriesStatus } from "$lib/api/types";
  import type { Orientation } from "./lane-layout";
  import type { SeriesTreeFilters as FilterState } from "$lib/stores/migrations/series-tree-canvas-state.svelte";
  import SeriesTreeFilters from "./SeriesTreeFilters.svelte";

  /**
   * Toolbar for the series tree canvas — hosts the filter chips + search
   * plus the viewport action group (orientation cycle, fit-to-view, reset,
   * shortcuts help, live zoom-percent readout).
   *
   * Everything is prop-driven; the parent owns filter + viewport state and
   * this component just paints + dispatches events.
   */
  interface Props {
    filters: FilterState;
    matchedCount: number;
    totalCount: number;
    orientation: Orientation;
    scalePercent: number;
    onToggleStatus: (status: MigrationSeriesStatus) => void;
    onSetHasPending: (v: boolean) => void;
    onSetHasFailed: (v: boolean) => void;
    onSetSearch: (text: string) => void;
    onClearFilters: () => void;
    onCycleOrientation: () => void;
    onFitToView: () => void;
    onResetZoom: () => void;
    onToggleHelp: () => void;
  }

  let {
    filters,
    matchedCount,
    totalCount,
    orientation,
    scalePercent,
    onToggleStatus,
    onSetHasPending,
    onSetHasFailed,
    onSetSearch,
    onClearFilters,
    onCycleOrientation,
    onFitToView,
    onResetZoom,
    onToggleHelp,
  }: Props = $props();

  const ORIENTATION_GLYPHS: Readonly<Record<Orientation, string>> = {
    TB: "↓",
    BT: "↑",
    LR: "→",
    RL: "←",
  };
</script>

<div class="ser-tree__toolbar">
  <SeriesTreeFilters
    {filters}
    {matchedCount}
    {totalCount}
    {onToggleStatus}
    {onSetHasPending}
    {onSetHasFailed}
    {onSetSearch}
    onClear={onClearFilters}
  />
  <div class="ser-tree__viewport-actions">
    <button
      type="button"
      class="ser-tree__vp-btn"
      title="Cycle orientation (o) — TB → LR → BT → RL"
      aria-label="Cycle tree orientation"
      onclick={onCycleOrientation}
    >
      <span class="ser-tree__vp-orient" aria-hidden="true">{ORIENTATION_GLYPHS[orientation]}</span>
      {orientation}
    </button>
    <button
      type="button"
      class="ser-tree__vp-btn"
      title="Fit to view (f)"
      aria-label="Fit tree to view"
      onclick={onFitToView}
    >
      Fit
    </button>
    <button
      type="button"
      class="ser-tree__vp-btn"
      title="Reset zoom to 100% (0)"
      aria-label="Reset zoom"
      onclick={onResetZoom}
    >
      1:1
    </button>
    <button
      type="button"
      class="ser-tree__vp-btn"
      title="Keyboard shortcuts (?)"
      aria-label="Show keyboard shortcuts"
      onclick={onToggleHelp}
    >
      ?
    </button>
    <span class="ser-tree__vp-scale" aria-label="Zoom level">{scalePercent}%</span>
  </div>
</div>

<style>
  .ser-tree__toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0 0.25rem;
  }

  .ser-tree__viewport-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }

  .ser-tree__vp-btn {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 2px 8px;
    font-size: 0.6875rem;
    border-radius: 6px;
    cursor: pointer;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .ser-tree__vp-btn:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .ser-tree__vp-orient {
    display: inline-block;
    margin-right: 0.25rem;
    font-family: var(--font-mono, ui-monospace, monospace);
    color: var(--text-primary);
  }

  .ser-tree__vp-scale {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    min-width: 3rem;
    text-align: right;
  }
</style>
