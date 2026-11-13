<script lang="ts">
  import type {
    ConflictMarker,
    ForkMarker,
    LaneVM,
    MergeMarker,
  } from "#lib/domain/migrations/series-lanes-view-model.ts";
  import type { MigrationExecutionStatus } from "#lib/api/types.ts";

  /**
   * Center pane: one vertical lane per visible series, all anchored under the
   * pinned baseline root. Within a lane the spine is implicit — migrations in
   * `order_index` order joined by a CSS rule, no layout engine, plain
   * vertical scroll. Between lanes, markers not graph: fork / merge ticks and
   * conflict badges rendered as chips with a straight CSS connector. Clicking
   * a conflict's Compare button opens the compare drawer for that pair.
   */

  interface Props {
    lanes: readonly LaneVM[];
    forkMarkers: readonly ForkMarker[];
    mergeMarkers: readonly MergeMarker[];
    conflictMarkers: readonly ConflictMarker[];
    /** Every series name by id (visible or not) for marker labels. */
    seriesNames: Record<string, string>;
    /** Which lanes are currently rendered, for "hidden lane" marker labels. */
    visibleSeriesIds: ReadonlySet<string> | null;
    selectedSeriesId: string | null;
    selectedMigrationId: string | null;
    /** Series id currently isolated, for the pressed state of its button. */
    isolatedSeriesId: string | null;
    onSelectSeries: (seriesId: string) => void;
    onToggleIsolate: (seriesId: string) => void;
    onSelectMigration: (migrationId: string | null, seriesId: string) => void;
    onOpenMigration: (migrationId: string, seriesId: string) => void;
    onOpenCompare: (sourceSeriesId: string, targetSeriesId: string) => void;
  }

  let {
    lanes,
    forkMarkers,
    mergeMarkers,
    conflictMarkers,
    seriesNames,
    visibleSeriesIds,
    selectedSeriesId,
    selectedMigrationId,
    isolatedSeriesId,
    onSelectSeries,
    onToggleIsolate,
    onSelectMigration,
    onOpenMigration,
    onOpenCompare,
  }: Props = $props();

  function nameOf(seriesId: string): string {
    return seriesNames[seriesId] ?? seriesId.slice(0, 8);
  }

  function isVisible(seriesId: string | null): boolean {
    return seriesId !== null && (visibleSeriesIds?.has(seriesId) ?? false);
  }

  function statusDot(status: MigrationExecutionStatus): string {
    switch (status) {
      case "applied":
        return "dot dot-success";
      case "failed":
        return "dot dot-error";
      case "pending":
        return "dot dot-warning";
      case "skipped":
        return "dot dot-muted";
      case "superseded":
        return "dot dot-muted";
    }
  }

  function conflictSeverityLabel(marker: ConflictMarker): string {
    switch (marker.severity) {
      case "hard_block":
        return "Hard block";
      case "review_required":
        return "Review required";
      case "ordering":
        return "Ordering";
      case "info":
        return "Info";
    }
  }

  // Keep the selected card in view when selection changes programmatically
  // (deep link, rail click, keyboard). Guarded so manual scroll isn't fought.
  let lanesEl: HTMLElement | null = $state(null);
  let lastScrolledTo: string | null = null;
  $effect(() => {
    const id = selectedMigrationId;
    if (!id || id === lastScrolledTo || !lanesEl) return;
    const card = lanesEl.querySelector(`[data-migration-id="${CSS.escape(id)}"]`);
    if (card) {
      lastScrolledTo = id;
      card.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  });
</script>

<div class="lanes-center">
  {#if lanes.length === 0}
    <div class="lanes-center__empty" role="status">
      <h2>No lanes visible</h2>
      <p>Toggle series on in the left rail to fan out the timeline.</p>
    </div>
  {:else}
    {#if forkMarkers.length > 0 || mergeMarkers.length > 0 || conflictMarkers.length > 0}
      <section class="lanes-links" aria-label="Links between visible lanes">
        {#each forkMarkers as marker (marker.toSeriesId)}
          <span class="lanes-links__chip">
            <span class="lanes-links__kind lanes-links__kind--fork">fork</span>
            <span class="mono">{marker.orphan ? "?" : nameOf(marker.fromSeriesId!)}</span>
            {#if !marker.orphan && marker.fromMigrationVersion}
              <span class="mono lanes-links__dim">@{marker.fromMigrationVersion}</span>
            {/if}
            <span class="lanes-links__line" aria-hidden="true"></span>
            <span class="mono">{nameOf(marker.toSeriesId)}</span>
            {#if !isVisible(marker.fromSeriesId)}
              <span class="lanes-links__dim">(source hidden)</span>
            {/if}
            {#if marker.orphan}
              <span class="lanes-links__dim">(fork point outside returned series)</span>
            {/if}
          </span>
        {/each}
        {#each mergeMarkers as marker (`${marker.fromSeriesId}->${marker.toSeriesId}`)}
          <span class="lanes-links__chip">
            <span class="lanes-links__kind lanes-links__kind--merge">merge</span>
            <span class="mono">{nameOf(marker.fromSeriesId)}</span>
            <span class="lanes-links__line" aria-hidden="true"></span>
            <span class="mono">{nameOf(marker.toSeriesId)}</span>
            {#if !isVisible(marker.toSeriesId)}
              <span class="lanes-links__dim">(target hidden)</span>
            {/if}
            {#if marker.legacyNoTarget}
              <span class="lanes-links__dim">(legacy, no target migration)</span>
            {/if}
          </span>
        {/each}
        {#each conflictMarkers as marker (marker.id)}
          <span class="lanes-links__chip lanes-links__chip--conflict">
            <span class="lanes-links__kind lanes-links__kind--conflict">
              ⚠ {conflictSeverityLabel(marker)}
            </span>
            <span class="mono">{nameOf(marker.aSeriesId)}</span>
            <span class="lanes-links__line lanes-links__line--conflict" aria-hidden="true"></span>
            <span class="mono">{nameOf(marker.bSeriesId)}</span>
            <button
              type="button"
              class="lanes-links__compare"
              onclick={() => onOpenCompare(marker.aSeriesId, marker.bSeriesId)}
            >
              Compare
            </button>
          </span>
        {/each}
      </section>
    {/if}

    <div class="lanes-center__scroll" bind:this={lanesEl}>
      {#each lanes as lane (lane.seriesId)}
        {@const selected = selectedSeriesId === lane.seriesId}
        <section
          class="lane"
          class:lane--selected={selected}
          class:lane--active={lane.isActive}
          aria-label={`Series lane ${lane.name}`}
        >
          <header class="lane__header">
            <div class="lane__title-row">
              <button
                type="button"
                class="lane__name"
                onclick={() => onSelectSeries(lane.seriesId)}
                aria-current={selected ? "true" : undefined}
              >
                {#if lane.isRoot}
                  <span class="badge badge-info" title="Pinned baseline root">📌 baseline</span>
                {/if}
                {lane.name}
              </button>
              <button
                type="button"
                class="lane__isolate"
                class:lane__isolate--active={isolatedSeriesId === lane.seriesId}
                onclick={() => onToggleIsolate(lane.seriesId)}
                title={isolatedSeriesId === lane.seriesId
                  ? "Restore previously visible lanes"
                  : "Show only this lane"}
                aria-label={isolatedSeriesId === lane.seriesId
                  ? `Restore lanes hidden by isolating ${lane.name}`
                  : `Show only ${lane.name}`}
                aria-pressed={isolatedSeriesId === lane.seriesId}
              >
                {isolatedSeriesId === lane.seriesId ? "restore" : "isolate"}
              </button>
            </div>
            <div class="lane__pills">
              <span class="badge badge-neutral" data-status={lane.status}>{lane.status}</span>
              {#if lane.isActive}
                <span class="badge badge-brand">active</span>
              {/if}
              <span class="badge badge-neutral">
                {lane.migrations.length} migration{lane.migrations.length === 1 ? "" : "s"}
              </span>
              {#if lane.raw.failed_count > 0}
                <span class="badge badge-error">{lane.raw.failed_count} failed</span>
              {/if}
            </div>
            {#if lane.forkSource}
              <p class="lane__marker lane__marker--fork">
                forked from <strong>{lane.forkSource.seriesName}</strong>
                <span class="mono">@{lane.forkSource.migrationVersion}</span>
              </p>
            {:else if lane.orphanFork}
              <p class="lane__marker lane__marker--warn">
                fork point <span class="mono">{lane.baseMigrationId}</span> is outside the returned series
              </p>
            {/if}
            {#if lane.raw.status === "merged" && lane.raw.merged_into_series_id}
              <p class="lane__marker lane__marker--merge">
                merged into <strong>{nameOf(lane.raw.merged_into_series_id)}</strong>
                {#if lane.raw.merged_into_migration_id}
                  <span class="mono">@{lane.raw.merged_into_migration_id.slice(0, 8)}</span>
                {:else}
                  <span>(legacy, no target migration)</span>
                {/if}
              </p>
            {/if}
          </header>

          {#if lane.migrations.length === 0}
            <p class="lane__empty">No migrations yet.</p>
          {:else}
            <ol class="lane__spine">
              {#each lane.migrations as migration (migration.id)}
                {@const isSelected = selectedMigrationId === migration.id}
                <li class="lane__stop" data-migration-id={migration.id}>
                  <button
                    type="button"
                    class="mig-card"
                    class:mig-card--selected={isSelected}
                    data-status={migration.status}
                    onclick={() => onSelectMigration(migration.id, lane.seriesId)}
                    ondblclick={() => onOpenMigration(migration.id, lane.seriesId)}
                    aria-current={isSelected ? "true" : undefined}
                    aria-label={`${migration.version} ${migration.label}, ${migration.status}${migration.hasConflict ? ", has conflict" : ""}`}
                  >
                    <span class={statusDot(migration.status)} aria-hidden="true"></span>
                    <span class="mig-card__body">
                      <span class="mig-card__version mono">{migration.version}</span>
                      <span class="mig-card__label">{migration.label}</span>
                      {#if migration.hasConflict}
                        <span class="badge badge-error">⚠ conflict</span>
                      {/if}
                      {#if migration.status === "failed" && migration.error}
                        <span class="mig-card__error">{migration.error}</span>
                      {/if}
                    </span>
                  </button>
                </li>
              {/each}
            </ol>
          {/if}
        </section>
      {/each}
    </div>
  {/if}
</div>

<style>
  .lanes-center {
    display: grid;
    gap: 0.625rem;
    min-width: 0;
    align-content: flex-start;
  }

  .lanes-center__empty {
    background: var(--surface);
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-lg);
    padding: 3rem 2rem;
    text-align: center;
    color: var(--text-secondary);
  }

  .lanes-center__empty h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
  }

  .lanes-center__empty p {
    margin: 0;
    font-size: 0.8125rem;
  }

  .lanes-links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 0.5rem 0.625rem;
    box-shadow: var(--shadow-sm);
  }

  .lanes-links__chip {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 2px 10px;
  }

  .lanes-links__chip--conflict {
    border-color: var(--error-border);
  }

  .lanes-links__kind {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .lanes-links__kind--fork {
    color: var(--series-active);
  }

  .lanes-links__kind--merge {
    color: var(--series-merged);
  }

  .lanes-links__kind--conflict {
    color: var(--error);
  }

  /* Straight CSS connector between the two lane names — deliberately a flat
     rule, never a curved arc. */
  .lanes-links__line {
    display: inline-block;
    width: 1.5rem;
    height: 2px;
    background: var(--border-strong);
    border-radius: 1px;
  }

  .lanes-links__line--conflict {
    background: var(--error);
  }

  .lanes-links__dim {
    color: var(--text-muted);
    font-size: 0.6875rem;
  }

  .lanes-links__compare {
    font: inherit;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    color: var(--text-primary);
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 1px 8px;
    cursor: pointer;
  }

  .lanes-links__compare:hover {
    border-color: var(--brand);
    color: var(--brand);
  }

  .lanes-center__scroll {
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
    overflow-x: auto;
    padding-bottom: 0.5rem;
    min-height: 24rem;
  }

  .lane {
    flex: 0 0 17rem;
    max-width: 17rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-sm);
    display: grid;
    align-content: flex-start;
    max-height: 70vh;
    overflow-y: auto;
  }

  .lane--selected {
    border-color: var(--brand);
    box-shadow: 0 0 0 1px var(--brand);
  }

  .lane--active {
    border-top: 3px solid var(--series-active);
  }

  .lane__header {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--surface);
    padding: 0.625rem 0.75rem;
    border-bottom: 1px solid var(--border);
    display: grid;
    gap: 0.375rem;
  }

  .lane__title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .lane__name {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font: inherit;
    background: none;
    border: none;
    padding: 0;
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    cursor: pointer;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lane__name:hover {
    color: var(--brand);
  }

  .lane__isolate {
    font: inherit;
    background: none;
    border: 1px solid var(--border);
    border-radius: 999px;
    color: var(--text-muted);
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 1px 8px;
    cursor: pointer;
    flex-shrink: 0;
  }

  .lane__isolate:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .lane__isolate--active {
    color: var(--brand);
    border-color: var(--brand);
    background: var(--brand-subtle);
  }

  .lane__pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .lane__marker {
    margin: 0;
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .lane__marker strong {
    color: var(--text-secondary);
  }

  .lane__marker--fork {
    border-left: 2px solid var(--series-active);
    padding-left: 0.375rem;
  }

  .lane__marker--merge {
    border-left: 2px solid var(--series-merged);
    padding-left: 0.375rem;
  }

  .lane__marker--warn {
    border-left: 2px solid var(--warning);
    padding-left: 0.375rem;
    color: var(--warning);
  }

  .lane__empty {
    margin: 0;
    padding: 1rem;
    font-size: 0.75rem;
    color: var(--text-muted);
    text-align: center;
  }

  /* Implicit spine: stops joined by a vertical rule, no layout engine. */
  .lane__spine {
    margin: 0;
    padding: 0.625rem 0.75rem 0.875rem;
    list-style: none;
    display: grid;
    gap: 0;
  }

  .lane__stop {
    position: relative;
    padding-left: 1.125rem;
    padding-bottom: 0.375rem;
  }

  .lane__stop::before {
    content: "";
    position: absolute;
    left: 5px;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--border);
    border-radius: 1px;
  }

  .lane__stop:first-child::before {
    top: 1rem;
  }

  .lane__stop:last-child::before {
    bottom: auto;
    height: 1rem;
  }

  .lane__stop:only-child::before {
    display: none;
  }

  .lane__stop::after {
    content: "";
    position: absolute;
    left: 2px;
    top: 1rem;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--surface);
    border: 2px solid var(--border-strong);
  }

  .mig-card {
    width: 100%;
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    text-align: left;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.5rem 0.625rem;
    cursor: pointer;
    font: inherit;
  }

  .mig-card:hover {
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }

  .mig-card--selected {
    border-color: var(--brand);
    box-shadow: 0 0 0 1px var(--brand);
  }

  .mig-card[data-status="failed"] {
    border-color: var(--error-border);
  }

  .mig-card[data-status="applied"] {
    border-color: color-mix(in oklab, var(--series-active) 40%, var(--border));
  }

  .mig-card__body {
    display: grid;
    gap: 0.125rem;
    min-width: 0;
    flex: 1;
  }

  .mig-card__version {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .mig-card__label {
    font-size: 0.75rem;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mig-card__error {
    font-size: 0.6875rem;
    color: var(--error);
    line-height: 1.35;
    word-break: break-word;
  }

  .mono {
    font-family: var(--font-mono);
  }

  @media (prefers-reduced-motion: reduce) {
    .lane,
    .mig-card {
      scroll-behavior: auto;
    }
  }
</style>
