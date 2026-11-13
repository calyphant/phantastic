<script lang="ts">
  import type { MigrationSeriesStatus } from "#lib/api/types.ts";
  import type { SeriesTreeFilters } from "#lib/stores/migrations/series-tree-canvas-state.svelte.ts";

  interface Props {
    filters: SeriesTreeFilters;
    /** Total series visible on the tree; the count chip reports "n of m" using this. */
    totalCount: number;
    /** How many of `totalCount` currently match the filter set. */
    matchedCount: number;
    onToggleStatus: (status: MigrationSeriesStatus) => void;
    onSetHasPending: (v: boolean) => void;
    onSetHasFailed: (v: boolean) => void;
    onSetSearch: (text: string) => void;
    onClear: () => void;
  }

  let {
    filters,
    totalCount,
    matchedCount,
    onToggleStatus,
    onSetHasPending,
    onSetHasFailed,
    onSetSearch,
    onClear,
  }: Props = $props();

  const STATUSES: readonly MigrationSeriesStatus[] = ["active", "archived", "merged", "abandoned"];

  // Local mirror of the search box so we can debounce updates upward without
  // making the caller responsible for the input's controlled value. Initial
  // value is snapshotted here; the $effect below re-syncs when the parent
  // filter state changes for reasons other than typing (clear, restore).
  // svelte-ignore state_referenced_locally
  let searchInput = $state(filters.search);
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  // Keep the local input in sync when filters are cleared or restored from
  // storage (an external source-of-truth flip that doesn't come from typing).
  $effect(() => {
    if (filters.search !== searchInput.toLowerCase()) {
      searchInput = filters.search;
    }
  });

  function handleSearchInput(e: Event): void {
    searchInput = (e.currentTarget as HTMLInputElement).value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      onSetSearch(searchInput);
    }, 120);
  }

  const hasAnyFilter = $derived(
    filters.statuses.size > 0 ||
      filters.hasPending ||
      filters.hasFailed ||
      filters.search.length > 0
  );
</script>

<div class="ser-tree-filters" role="group" aria-label="Series filters">
  <div class="ser-tree-filters__chips">
    {#each STATUSES as status (status)}
      {@const active = filters.statuses.has(status)}
      <button
        type="button"
        class="ser-tree-filters__chip ser-tree-filters__chip--status"
        class:ser-tree-filters__chip--active={active}
        data-status={status}
        aria-pressed={active}
        onclick={() => onToggleStatus(status)}
      >
        {status}
      </button>
    {/each}
    <button
      type="button"
      class="ser-tree-filters__chip"
      class:ser-tree-filters__chip--active={filters.hasPending}
      aria-pressed={filters.hasPending}
      onclick={() => onSetHasPending(!filters.hasPending)}
    >
      Has pending
    </button>
    <button
      type="button"
      class="ser-tree-filters__chip"
      class:ser-tree-filters__chip--active={filters.hasFailed}
      aria-pressed={filters.hasFailed}
      onclick={() => onSetHasFailed(!filters.hasFailed)}
    >
      Has failed
    </button>
  </div>

  <label class="ser-tree-filters__search">
    <span class="visually-hidden">Search series by name</span>
    <input
      type="search"
      placeholder="Search series…"
      value={searchInput}
      oninput={handleSearchInput}
      aria-label="Search series by name"
    />
  </label>

  <span class="ser-tree-filters__count" aria-live="polite">
    {matchedCount} / {totalCount}
  </span>

  {#if hasAnyFilter}
    <button type="button" class="ser-tree-filters__clear" onclick={onClear}>Clear</button>
  {/if}
</div>

<style>
  .ser-tree-filters {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .ser-tree-filters__chips {
    display: inline-flex;
    gap: 0.25rem;
    flex-wrap: wrap;
  }

  .ser-tree-filters__chip {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    cursor: pointer;
    transition:
      color 120ms ease,
      border-color 120ms ease,
      background 120ms ease;
  }

  .ser-tree-filters__chip:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .ser-tree-filters__chip--active {
    color: var(--text-primary);
    background: var(--surface-subtle);
    border-color: var(--border-strong);
  }

  .ser-tree-filters__chip--status[data-status="active"].ser-tree-filters__chip--active {
    background: color-mix(in oklab, var(--series-active) 12%, var(--surface));
    border-color: var(--series-active);
    color: var(--series-active);
  }

  .ser-tree-filters__chip--status[data-status="archived"].ser-tree-filters__chip--active,
  .ser-tree-filters__chip--status[data-status="abandoned"].ser-tree-filters__chip--active {
    background: color-mix(in oklab, var(--series-archived) 12%, var(--surface));
    border-color: var(--series-archived);
    color: var(--text-secondary);
  }

  .ser-tree-filters__chip--status[data-status="merged"].ser-tree-filters__chip--active {
    background: color-mix(in oklab, var(--series-merged) 12%, var(--surface));
    border-color: var(--series-merged);
    color: var(--series-merged);
  }

  .ser-tree-filters__search {
    display: inline-flex;
    align-items: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 2px 8px;
  }

  .ser-tree-filters__search input {
    background: transparent;
    border: none;
    outline: none;
    font-size: 0.8125rem;
    color: var(--text-primary);
    width: 12rem;
    padding: 0;
  }

  .ser-tree-filters__search input::placeholder {
    color: var(--text-muted);
  }

  .ser-tree-filters__search:focus-within {
    border-color: var(--brand);
    box-shadow: 0 0 0 2px var(--focus-ring);
  }

  .ser-tree-filters__count {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .ser-tree-filters__clear {
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 0.6875rem;
    cursor: pointer;
    text-decoration: underline;
  }

  .ser-tree-filters__clear:hover {
    color: var(--text-primary);
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    border: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .ser-tree-filters__chip {
      transition: none !important;
    }
  }
</style>
