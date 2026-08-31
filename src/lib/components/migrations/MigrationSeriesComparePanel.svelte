<script lang="ts">
  import type { MigrationSeriesCompareResponse, MigrationSeriesResponse } from "$lib/api/types";
  import type { SeriesCompareCacheEntry } from "$lib/stores/migrations/series-state.svelte";

  interface Props {
    sourceSeries: MigrationSeriesResponse;
    /** Other series available as compare targets — ordinarily every other unarchived series. */
    availableTargets: MigrationSeriesResponse[];
    /** Currently-selected target's compare cache entry, or null when nothing is picked. */
    entry: SeriesCompareCacheEntry | null;
    /** The active compare target id (mirror of series-state.compareTargetId). */
    targetSeriesId: string | null;
    /** Operation-lock signal from series-state — when true, mutating actions freeze. */
    operationLocked: boolean;
    /** Whether the connection is read-only or the user's role can't rebase/merge. */
    readOnly: boolean;
    onSelectTarget: (targetSeriesId: string | null) => void;
    onRefresh: () => void;
    onRebase: (target: MigrationSeriesResponse, compare: MigrationSeriesCompareResponse) => void;
    onMerge: (target: MigrationSeriesResponse, compare: MigrationSeriesCompareResponse) => void;
    onClose?: () => void;
  }

  let {
    sourceSeries,
    availableTargets,
    entry,
    targetSeriesId,
    operationLocked,
    readOnly,
    onSelectTarget,
    onRefresh,
    onRebase,
    onMerge,
    onClose,
  }: Props = $props();

  const targetSeries = $derived(availableTargets.find((s) => s.id === targetSeriesId) ?? null);

  // Loaded compare payload for the current target — everything below the picker
  // reads from this. The panel never re-derives merge_status; the backend is
  // authoritative and we render what it sent.
  const loadedCompare = $derived(
    entry && entry.status.status === "loaded" ? entry.status.data : null
  );

  const mergeStatusBadge = $derived(
    loadedCompare
      ? loadedCompare.merge_status === "clean"
        ? "clean"
        : loadedCompare.merge_status === "conflicts"
          ? "conflicts"
          : "blocked"
      : null
  );
</script>

<aside class="cmp-panel" aria-labelledby="cmp-panel-title">
  <header class="cmp-panel__header">
    <div>
      <span class="cmp-panel__eyebrow">Compare series</span>
      <h3 id="cmp-panel-title" class="cmp-panel__title">
        {sourceSeries.name}
        <span class="cmp-panel__arrow" aria-hidden="true">→</span>
        {targetSeries ? targetSeries.name : "pick target"}
      </h3>
    </div>
    {#if onClose}
      <button type="button" class="cmp-panel__close" onclick={onClose} aria-label="Close panel">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"
          ><path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          /></svg
        >
      </button>
    {/if}
  </header>

  <div class="cmp-panel__picker">
    <label class="cmp-panel__field">
      <span class="cmp-panel__legend">Target</span>
      <select
        class="cmp-panel__input"
        value={targetSeriesId ?? ""}
        onchange={(e) => onSelectTarget((e.currentTarget as HTMLSelectElement).value || null)}
      >
        <option value="">Choose a series…</option>
        {#each availableTargets as t (t.id)}
          <option value={t.id}>{t.name}{t.is_active ? " · active" : ""}</option>
        {/each}
      </select>
    </label>
    <button
      type="button"
      class="cmp-panel__refresh"
      onclick={onRefresh}
      disabled={!targetSeriesId || entry?.status.status === "loading"}
      title="Re-fetch comparison"
    >
      Refresh
    </button>
  </div>

  {#if operationLocked}
    <div class="cmp-panel__banner cmp-panel__banner--lock" role="status">
      A series operation is in progress. Rebase and merge are disabled until it clears.
    </div>
  {/if}

  {#if !targetSeriesId}
    <div class="cmp-panel__empty">
      Pick a target series above to see what would move on rebase or merge.
    </div>
  {:else if entry?.status.status === "loading"}
    <div class="cmp-panel__empty">Loading comparison…</div>
  {:else if entry?.status.status === "error"}
    <div class="cmp-panel__banner cmp-panel__banner--error" role="alert">
      Compare failed: {entry.status.message}
    </div>
  {:else if loadedCompare && targetSeries}
    <section class="cmp-panel__summary">
      <div class="cmp-panel__stat">
        <span class="cmp-panel__stat-label">Merge status</span>
        <span class="cmp-panel__badge cmp-panel__badge--{mergeStatusBadge}">
          {loadedCompare.merge_status}
        </span>
      </div>
      <div class="cmp-panel__stat">
        <span class="cmp-panel__stat-label">Only in source</span>
        <span class="cmp-panel__stat-value">
          {loadedCompare.migrations_only_in_source.length}
        </span>
      </div>
      <div class="cmp-panel__stat">
        <span class="cmp-panel__stat-label">Only in target</span>
        <span class="cmp-panel__stat-value">
          {loadedCompare.migrations_only_in_target.length}
        </span>
      </div>
      <div class="cmp-panel__stat">
        <span class="cmp-panel__stat-label">Common ancestor</span>
        <span class="cmp-panel__stat-value">
          {loadedCompare.common_ancestor?.id ?? "—"}
        </span>
      </div>
    </section>

    {#if loadedCompare.warnings.length > 0}
      <section class="cmp-panel__banner cmp-panel__banner--warn" role="status">
        <strong>Warnings:</strong>
        <ul>
          {#each loadedCompare.warnings as w, i (i)}<li>{w}</li>{/each}
        </ul>
      </section>
    {/if}

    <section class="cmp-panel__columns">
      <div class="cmp-panel__column">
        <h4 class="cmp-panel__col-title">
          Only in <code>{sourceSeries.name}</code>
        </h4>
        {#if loadedCompare.migrations_only_in_source.length === 0}
          <p class="cmp-panel__col-empty">No unique migrations.</p>
        {:else}
          <ul class="cmp-panel__migration-list">
            {#each loadedCompare.migrations_only_in_source as m (m.id)}
              <li class="cmp-panel__migration">
                <code>{m.version ?? m.id}</code>
                <span>{m.label ?? ""}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      <div class="cmp-panel__column">
        <h4 class="cmp-panel__col-title">
          Only in <code>{targetSeries.name}</code>
        </h4>
        {#if loadedCompare.migrations_only_in_target.length === 0}
          <p class="cmp-panel__col-empty">No unique migrations.</p>
        {:else}
          <ul class="cmp-panel__migration-list">
            {#each loadedCompare.migrations_only_in_target as m (m.id)}
              <li class="cmp-panel__migration">
                <code>{m.version ?? m.id}</code>
                <span>{m.label ?? ""}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </section>

    <footer class="cmp-panel__actions">
      <button
        type="button"
        class="btn btn-ghost"
        disabled={readOnly || operationLocked || mergeStatusBadge !== "clean"}
        onclick={() => onRebase(targetSeries, loadedCompare)}
      >
        Rebase source onto target
      </button>
      <button
        type="button"
        class="btn btn-primary"
        disabled={readOnly || operationLocked || mergeStatusBadge !== "clean"}
        onclick={() => onMerge(targetSeries, loadedCompare)}
      >
        Merge source into target
      </button>
    </footer>
    {#if mergeStatusBadge !== "clean"}
      <p class="cmp-panel__actions-hint">
        Rebase and merge are disabled until merge status is <strong>clean</strong>.
      </p>
    {/if}
  {/if}
</aside>

<style>
  .cmp-panel {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    background: var(--surface);
    padding: 0.875rem 1rem;
    display: grid;
    gap: 0.75rem;
    max-width: 900px;
  }
  .cmp-panel__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .cmp-panel__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
  }
  .cmp-panel__title {
    margin: 0.125rem 0 0;
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
    display: flex;
    align-items: center;
    gap: 0.375rem;
    flex-wrap: wrap;
  }
  .cmp-panel__arrow {
    color: var(--text-muted);
    font-weight: 500;
  }
  .cmp-panel__close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }
  .cmp-panel__close:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .cmp-panel__picker {
    display: flex;
    align-items: flex-end;
    gap: 0.5rem;
  }
  .cmp-panel__field {
    display: grid;
    gap: 0.375rem;
    flex: 1;
  }
  .cmp-panel__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .cmp-panel__input {
    font: inherit;
    padding: 0.4rem 0.5rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .cmp-panel__input:focus {
    outline: 2px solid var(--brand);
    outline-offset: -1px;
  }
  .cmp-panel__refresh {
    padding: 0.4rem 0.75rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
  }
  .cmp-panel__refresh:hover:not(:disabled) {
    background: var(--surface-subtle);
  }
  .cmp-panel__refresh:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .cmp-panel__empty {
    padding: 1rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.8125rem;
    border: 1px dashed var(--border);
    border-radius: 8px;
  }
  .cmp-panel__banner {
    padding: 0.5rem 0.75rem;
    border-radius: 6px;
    font-size: 0.8125rem;
    line-height: 1.4;
  }
  .cmp-panel__banner ul {
    margin: 0.25rem 0 0;
    padding-left: 1rem;
  }
  .cmp-panel__banner--lock {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--warning) 40%, transparent);
    color: var(--text-primary);
  }
  .cmp-panel__banner--warn {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--warning) 40%, transparent);
    color: var(--text-primary);
  }
  .cmp-panel__banner--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--error) 40%, transparent);
    color: var(--text-primary);
  }
  .cmp-panel__summary {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.5rem;
  }
  .cmp-panel__stat {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-subtle);
  }
  .cmp-panel__stat-label {
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .cmp-panel__stat-value {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
  }
  .cmp-panel__badge {
    align-self: flex-start;
    display: inline-block;
    padding: 0.15rem 0.5rem;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .cmp-panel__badge--clean {
    background: color-mix(in oklab, var(--success) 15%, var(--surface));
    color: var(--success);
  }
  .cmp-panel__badge--conflicts {
    background: color-mix(in oklab, var(--warning) 15%, var(--surface));
    color: var(--warning);
  }
  .cmp-panel__badge--blocked {
    background: color-mix(in oklab, var(--error) 15%, var(--surface));
    color: var(--error);
  }
  .cmp-panel__columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 0.5rem;
  }
  .cmp-panel__column {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.5rem 0.625rem;
    background: var(--surface-subtle);
  }
  .cmp-panel__col-title {
    margin: 0 0 0.375rem;
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--text-secondary);
    letter-spacing: 0.02em;
  }
  .cmp-panel__col-title code {
    font-family: var(--font-mono);
    color: var(--text-primary);
  }
  .cmp-panel__col-empty {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .cmp-panel__migration-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.25rem;
  }
  .cmp-panel__migration {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .cmp-panel__migration code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--text-primary);
    white-space: nowrap;
  }
  .cmp-panel__actions {
    display: flex;
    gap: 0.5rem;
    justify-content: flex-end;
    padding-top: 0.5rem;
    border-top: 1px solid var(--border);
  }
  .cmp-panel__actions-hint {
    margin: 0;
    text-align: right;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
</style>
