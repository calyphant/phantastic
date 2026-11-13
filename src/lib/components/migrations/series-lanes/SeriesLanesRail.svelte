<script lang="ts">
  import type { MigrationSeriesStatus } from "#lib/api/types.ts";
  import type { LaneVM } from "#lib/domain/migrations/series-lanes-view-model.ts";
  import { pendingApprovalCount } from "#lib/domain/migrations/series-lanes-view-model.ts";
  import type { LanesViewFilters } from "#lib/stores/migrations/series-lanes-view-state.svelte.ts";

  /**
   * Left rail for the multi-lane series timeline. Lists every series from
   * `GET .../series/tree` with search/status filtering, per-series
   * visibility checkboxes (drive the center lanes), and pending / conflict /
   * approval badges. The divergent-heads banner on top is the multi-head
   * signal — always visible, never hidden in a drawer.
   *
   * NOTE: `has_divergent_heads` is served by `GET .../conflicts`, not the
   * tree endpoint (tree carries `conflict_edges` only). The page fetches it
   * alongside and hands the result in as `divergent`.
   */

  export interface RailDivergentState {
    phase: "idle" | "loading" | "loaded" | "error";
    hasDivergentHeads: boolean;
    divergentHeadVersions: string[];
    message: string | null;
    onRetry: () => void;
  }

  interface Props {
    lanes: readonly LaneVM[];
    /** Total lanes in the tree (unfiltered) — the honest denominator. */
    totalCount: number;
    visibleSeriesIds: ReadonlySet<string> | null;
    selectedSeriesId: string | null;
    filters: LanesViewFilters;
    divergent: RailDivergentState;
    onToggleVisibility: (seriesId: string) => void;
    onSelectSeries: (seriesId: string) => void;
    onShowAll: () => void;
    onSearch: (text: string) => void;
    onToggleStatus: (status: MigrationSeriesStatus) => void;
    onClearFilters: () => void;
  }

  let {
    lanes,
    totalCount,
    visibleSeriesIds,
    selectedSeriesId,
    filters,
    divergent,
    onToggleVisibility,
    onSelectSeries,
    onShowAll,
    onSearch,
    onToggleStatus,
    onClearFilters,
  }: Props = $props();

  const STATUSES: readonly MigrationSeriesStatus[] = ["active", "archived", "merged", "abandoned"];

  // Local mirror of the search box; debounced upward so typing doesn't
  // re-derive the lane list on every keystroke.
  // svelte-ignore state_referenced_locally
  let searchInput = $state(filters.search);
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    if (filters.search !== searchInput.toLowerCase()) searchInput = filters.search;
  });

  function handleSearchInput(e: Event): void {
    searchInput = (e.currentTarget as HTMLInputElement).value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      onSearch(searchInput);
    }, 120);
  }

  const visibleCount = $derived(visibleSeriesIds?.size ?? 0);
  const hasAnyFilter = $derived(filters.statuses.size > 0 || filters.search.length > 0);
  const allVisible = $derived(visibleSeriesIds !== null && visibleCount >= totalCount);

  function conflictCount(lane: LaneVM): number {
    let n = 0;
    for (const m of lane.migrations) if (m.hasConflict) n++;
    return n;
  }
</script>

<div class="lanes-rail" aria-label="Series list">
  {#if divergent.phase === "loading" || divergent.phase === "idle"}
    <div class="lanes-rail__divergent lanes-rail__divergent--loading" role="status">
      Checking for divergent heads…
    </div>
  {:else if divergent.phase === "error"}
    <div class="lanes-rail__divergent lanes-rail__divergent--error" role="alert">
      <span>Couldn't check divergent heads: {divergent.message ?? "unknown error"}</span>
      <button type="button" class="lanes-rail__retry" onclick={divergent.onRetry}>Retry</button>
    </div>
  {:else if divergent.hasDivergentHeads}
    <div class="lanes-rail__divergent lanes-rail__divergent--warn" role="status">
      <strong>Divergent heads</strong>
      <span class="lanes-rail__divergent-versions mono">
        {divergent.divergentHeadVersions.join(", ")}
      </span>
    </div>
  {/if}

  <div class="lanes-rail__controls">
    <label class="lanes-rail__search">
      <span class="sr-only">Search series by name</span>
      <input
        type="search"
        placeholder="Search series…"
        value={searchInput}
        oninput={handleSearchInput}
        aria-label="Search series by name"
      />
    </label>
    <div class="lanes-rail__chips" role="group" aria-label="Filter by status">
      {#each STATUSES as status (status)}
        {@const active = filters.statuses.has(status)}
        <button
          type="button"
          class="lanes-rail__chip"
          class:lanes-rail__chip--active={active}
          data-status={status}
          aria-pressed={active}
          onclick={() => onToggleStatus(status)}
        >
          {status}
        </button>
      {/each}
    </div>
    <div class="lanes-rail__meta">
      <span aria-live="polite">
        {visibleCount} of {totalCount} lanes visible{#if hasAnyFilter}<span>
            · {lanes.length} match filters</span
          >{/if}
      </span>
      <span class="lanes-rail__meta-actions">
        {#if !allVisible}
          <button
            type="button"
            class="lanes-rail__clear"
            onclick={onShowAll}
            title="Show every series lane in the center"
          >
            Show all
          </button>
        {/if}
        {#if hasAnyFilter}
          <button
            type="button"
            class="lanes-rail__clear"
            onclick={onClearFilters}
            title="Clear search and status filters"
          >
            Clear filters
          </button>
        {/if}
      </span>
    </div>
  </div>

  <ul class="lanes-rail__list">
    {#each lanes as lane (lane.seriesId)}
      {@const visible = visibleSeriesIds?.has(lane.seriesId) ?? false}
      {@const selected = selectedSeriesId === lane.seriesId}
      {@const conflicts = conflictCount(lane)}
      {@const approvals = pendingApprovalCount(lane.raw.approval_summary)}
      <li>
        <div
          class="lanes-rail__row"
          class:lanes-rail__row--selected={selected}
          class:lanes-rail__row--hidden={!visible}
        >
          <input
            type="checkbox"
            class="lanes-rail__check"
            checked={visible}
            onchange={() => onToggleVisibility(lane.seriesId)}
            aria-label={`Toggle ${lane.name} lane visibility`}
          />
          <button
            type="button"
            class="lanes-rail__main"
            onclick={() => onSelectSeries(lane.seriesId)}
            aria-current={selected ? "true" : undefined}
          >
            <span class="lanes-rail__name">
              {#if lane.isActive}
                <span class="dot dot-brand" aria-hidden="true"></span>
              {/if}
              {lane.name}
            </span>
            <span class="lanes-rail__pills">
              <span class="badge badge-neutral" data-status={lane.status}>{lane.status}</span>
              {#if lane.isRoot}
                <span class="badge badge-info">baseline</span>
              {/if}
              {#if lane.raw.pending_count > 0}
                <span class="badge badge-warning" title="Pending migrations">
                  {lane.raw.pending_count} pending
                </span>
              {/if}
              {#if lane.raw.failed_count > 0}
                <span class="badge badge-error" title="Failed migrations">
                  {lane.raw.failed_count} failed
                </span>
              {/if}
              {#if conflicts > 0}
                <span class="badge badge-error" title="Migrations with conflicts">
                  ⚠ {conflicts}
                </span>
              {/if}
              {#if approvals !== null && approvals > 0}
                <span class="badge badge-pulse" title="Pending approvals">
                  ⏳ {approvals}
                </span>
              {/if}
              {#if lane.raw.retention_hold}
                <span class="badge badge-warning" title="Retention hold">hold</span>
              {/if}
            </span>
          </button>
        </div>
      </li>
    {/each}
  </ul>
</div>

<style>
  .lanes-rail {
    display: grid;
    gap: 0.625rem;
    align-content: flex-start;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 0.75rem;
    box-shadow: var(--shadow-sm);
  }

  .lanes-rail__divergent {
    padding: 0.5rem 0.625rem;
    border-radius: var(--radius-md);
    font-size: 0.75rem;
    border: 1px solid var(--border);
    display: grid;
    gap: 0.125rem;
  }

  .lanes-rail__divergent--loading {
    color: var(--text-muted);
    background: var(--surface-subtle);
  }

  .lanes-rail__divergent--error {
    color: var(--error);
    background: var(--error-subtle);
    border-color: var(--error-border);
  }

  .lanes-rail__divergent--warn {
    color: var(--warning);
    background: var(--warning-subtle);
    border-color: var(--warning-border);
  }

  .lanes-rail__divergent--warn strong {
    color: var(--text-primary);
    font-size: 0.75rem;
  }

  .lanes-rail__divergent-versions {
    font-size: 0.6875rem;
    color: var(--text-secondary);
    word-break: break-word;
  }

  .lanes-rail__retry {
    justify-self: start;
    background: none;
    border: none;
    color: var(--brand);
    cursor: pointer;
    text-decoration: underline;
    font: inherit;
    padding: 0;
  }

  .lanes-rail__controls {
    display: grid;
    gap: 0.5rem;
  }

  .lanes-rail__search {
    display: flex;
  }

  .lanes-rail__search input {
    width: 100%;
    font: inherit;
    font-size: 0.8125rem;
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text-primary);
  }

  .lanes-rail__search input:focus {
    outline: none;
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .lanes-rail__chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .lanes-rail__chip {
    font: inherit;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    cursor: pointer;
  }

  .lanes-rail__chip--active[data-status="active"] {
    color: var(--series-active);
    border-color: var(--series-active);
  }

  .lanes-rail__chip--active[data-status="merged"] {
    color: var(--series-merged);
    border-color: var(--series-merged);
  }

  .lanes-rail__chip--active[data-status="archived"],
  .lanes-rail__chip--active[data-status="abandoned"] {
    color: var(--text-primary);
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }

  .lanes-rail__meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .lanes-rail__meta-actions {
    display: inline-flex;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  .lanes-rail__clear {
    font: inherit;
    background: none;
    border: none;
    color: var(--text-muted);
    font-size: 0.6875rem;
    cursor: pointer;
    text-decoration: underline;
    padding: 0;
  }

  .lanes-rail__clear:hover {
    color: var(--text-primary);
  }

  .lanes-rail__list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.25rem;
    max-height: 60vh;
    overflow-y: auto;
  }

  .lanes-rail__row {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .lanes-rail__row--selected {
    border-color: var(--brand);
    box-shadow: 0 0 0 1px var(--brand);
  }

  .lanes-rail__row--hidden {
    opacity: 0.55;
  }

  .lanes-rail__check {
    margin-top: 2px;
    accent-color: var(--brand);
    width: 0.9375rem;
    height: 0.9375rem;
    flex-shrink: 0;
    cursor: pointer;
  }

  .lanes-rail__main {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 0.25rem;
    font: inherit;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    text-align: left;
  }

  .lanes-rail__name {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lanes-rail__pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .mono {
    font-family: var(--font-mono);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
  }
</style>
