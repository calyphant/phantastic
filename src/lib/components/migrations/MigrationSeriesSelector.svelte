<script lang="ts">
  import type { MigrationSeriesResponse } from "#lib/api/types.ts";
  import {
    resolveSelectorMode,
    toDisplayRows,
    type SeriesSelectorMode,
  } from "#lib/stores/migrations/series-selector.ts";

  interface Props {
    /**
     * All series the caller has loaded for this connection. Archived / merged
     * / abandoned entries stay in the list — they render as non-selectable so
     * the user can see them, but they can never be chosen (surface map § 5
     * "Series handling").
     */
    series: readonly MigrationSeriesResponse[];
    /**
     * The connection's active series id. In read-only mode it is the only
     * series the caller will ever send; in selectable mode it is the default.
     */
    activeSeriesId: string | null;
    /**
     * The series id the user has picked. Fall back to `activeSeriesId` when
     * unset. Ignored in read-only mode.
     */
    selectedSeriesId?: string | null;
    /**
     * Caller intent per § 4.4.5: `true` when the surrounding create route
     * accepts `series_id`. When `false` this component is locked to
     * read-only against the active series regardless of the loaded list.
     * Today no create route accepts it, so this is `false` for every caller
     * until the backend adds the field.
     */
    allowSeriesSelection: boolean;
    /**
     * Drift signal wired by the caller — surface map § 5 "Active-series
     * drift". When true the selector shows a stale warning and asks the
     * caller to refresh before submitting.
     */
    activeSeriesStale?: boolean;
    /**
     * Optional loader state so the caller can render the same series-empty
     * hint whether the fetch never ran or came back empty.
     */
    isLoading?: boolean;
    /** Optional load error surfaced to the user with a retry affordance. */
    loadError?: string | null;
    /**
     * Emitted when the user picks a different series. Only fires in
     * selectable mode and only for a series that is currently selectable.
     */
    onSelect?: (seriesId: string) => void;
    /** Emitted when the user clicks the retry button after a load error. */
    onRetry?: () => void;
    /**
     * Emitted when the user clicks the refresh affordance under a stale-
     * active-series warning. Caller is expected to close and reopen the
     * host modal with the fresh active series (§ 5 rule).
     */
    onRefreshActive?: () => void;
  }

  let {
    series,
    activeSeriesId,
    selectedSeriesId = null,
    allowSeriesSelection,
    activeSeriesStale = false,
    isLoading = false,
    loadError = null,
    onSelect,
    onRetry,
    onRefreshActive,
  }: Props = $props();

  const mode: SeriesSelectorMode = $derived(resolveSelectorMode(allowSeriesSelection, series));

  const effectiveSelected = $derived(
    mode === "read-only" ? activeSeriesId : (selectedSeriesId ?? activeSeriesId)
  );

  const rows = $derived(toDisplayRows(series, activeSeriesId, effectiveSelected));
  const activeRow = $derived(rows.find((r) => r.isActive) ?? null);

  function handleSelect(id: string, isSelectable: boolean) {
    if (mode !== "selectable" || !isSelectable) return;
    if (id === effectiveSelected) return;
    onSelect?.(id);
  }

  function statusLabel(status: MigrationSeriesResponse["status"]): string {
    switch (status) {
      case "active":
        return "Active";
      case "archived":
        return "Archived";
      case "merged":
        return "Merged";
      case "abandoned":
        return "Abandoned";
    }
  }
</script>

<div class="series-selector" data-mode={mode} aria-busy={isLoading}>
  <div class="series-selector__head">
    <span class="series-selector__label">Series</span>
    {#if mode === "read-only"}
      <span
        class="series-selector__mode-tag"
        title="This create route does not accept a series id."
      >
        Read-only · active series
      </span>
    {:else}
      <span class="series-selector__mode-tag series-selector__mode-tag--selectable">
        Selectable
      </span>
    {/if}
  </div>

  {#if loadError}
    <div class="series-selector__error" role="alert">
      <span>{loadError}</span>
      {#if onRetry}
        <button type="button" class="series-selector__link" onclick={() => onRetry?.()}
          >Retry</button
        >
      {/if}
    </div>
  {:else if isLoading && rows.length === 0}
    <p class="series-selector__hint">Loading series…</p>
  {:else if rows.length === 0}
    <p class="series-selector__hint">
      No series loaded — the active series will be used implicitly.
    </p>
  {:else if mode === "read-only"}
    {#if activeRow}
      <div class="series-selector__row series-selector__row--readonly" aria-live="polite">
        <span class="series-selector__row-name">{activeRow.name}</span>
        <code class="series-selector__row-id">{activeRow.id}</code>
        <span class="series-selector__badge series-selector__badge--{activeRow.status}">
          {statusLabel(activeRow.status)}
        </span>
        {#if activeRow.pendingCount > 0}
          <span class="series-selector__badge series-selector__badge--muted">
            {activeRow.pendingCount} pending
          </span>
        {/if}
      </div>
    {:else}
      <p class="series-selector__hint">No active series set for this connection.</p>
    {/if}
  {:else}
    <ul class="series-selector__list" role="radiogroup" aria-label="Migration series">
      {#each rows as row (row.id)}
        <li>
          <button
            type="button"
            role="radio"
            aria-checked={row.isSelected}
            class="series-selector__row"
            class:series-selector__row--selected={row.isSelected}
            class:series-selector__row--active={row.isActive}
            class:series-selector__row--disabled={!row.isSelectable}
            disabled={!row.isSelectable}
            title={row.isSelectable
              ? row.isActive
                ? "Active series (default)"
                : "Selectable series"
              : `${statusLabel(row.status)} series — cannot receive new migrations`}
            onclick={() => handleSelect(row.id, row.isSelectable)}
          >
            <span class="series-selector__row-name">{row.name}</span>
            <code class="series-selector__row-id">{row.id}</code>
            <span class="series-selector__badge series-selector__badge--{row.status}">
              {statusLabel(row.status)}
            </span>
            {#if row.isActive}
              <span class="series-selector__badge series-selector__badge--active-hint">
                Active
              </span>
            {/if}
            {#if row.pendingCount > 0}
              <span class="series-selector__badge series-selector__badge--muted">
                {row.pendingCount} pending
              </span>
            {/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if activeSeriesStale}
    <div class="series-selector__stale" role="alert">
      <p>
        The active series changed while this dialog was open. Close and reopen the dialog to pick up
        the new default before saving.
      </p>
      {#if onRefreshActive}
        <button type="button" class="series-selector__link" onclick={() => onRefreshActive?.()}>
          Refresh
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .series-selector {
    display: grid;
    gap: 0.5rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-subtle);
  }

  .series-selector__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .series-selector__label {
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-secondary);
  }

  .series-selector__mode-tag {
    font-size: 0.6875rem;
    padding: 2px 6px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
  }

  .series-selector__mode-tag--selectable {
    color: var(--brand, var(--text-primary));
    border-color: color-mix(in oklab, var(--brand, currentColor) 40%, transparent);
  }

  .series-selector__hint {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .series-selector__error {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--error);
  }

  .series-selector__list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.375rem;
  }

  .series-selector__row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text-primary);
    font: inherit;
    text-align: left;
    cursor: pointer;
    width: 100%;
  }

  .series-selector__row:hover:not(:disabled) {
    border-color: color-mix(in oklab, var(--brand, currentColor) 50%, var(--border));
  }

  .series-selector__row--readonly {
    cursor: default;
  }

  .series-selector__row--selected {
    border-color: var(--brand, currentColor);
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--brand, currentColor) 40%, transparent);
  }

  .series-selector__row--active .series-selector__row-name::after {
    content: "";
    display: inline-block;
    width: 6px;
    height: 6px;
    margin-left: 0.375rem;
    border-radius: 999px;
    background: var(--success, currentColor);
    vertical-align: middle;
  }

  .series-selector__row--disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .series-selector__row-name {
    font-weight: 600;
    font-size: 0.8125rem;
  }

  .series-selector__row-id {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .series-selector__badge {
    font-size: 0.6875rem;
    padding: 2px 6px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .series-selector__badge--active {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .series-selector__badge--archived {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .series-selector__badge--merged,
  .series-selector__badge--abandoned {
    color: var(--text-muted);
  }

  .series-selector__badge--active-hint {
    color: var(--brand, var(--text-primary));
    border-color: color-mix(in oklab, var(--brand, currentColor) 40%, transparent);
  }

  .series-selector__stale {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem;
    border-radius: 6px;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    color: var(--warning);
    font-size: 0.75rem;
  }

  .series-selector__stale p {
    margin: 0;
  }

  .series-selector__link {
    background: transparent;
    border: none;
    color: inherit;
    text-decoration: underline;
    cursor: pointer;
    font: inherit;
    padding: 0;
  }
</style>
