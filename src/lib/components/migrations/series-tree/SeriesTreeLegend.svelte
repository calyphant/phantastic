<script lang="ts">
  import type { MigrationConflictEdgeSeverity } from "#lib/api/types.ts";

  /**
   * Legend for the four edge classes plus the conflict severity scale.
   * Only shows severities that are actually present in the current tree
   * — keeps the legend from advertising signal the reader can't find
   * in the current view.
   */
  interface Props {
    presentSeverities: ReadonlySet<MigrationConflictEdgeSeverity>;
  }

  let { presentSeverities }: Props = $props();

  const severityRows: { severity: MigrationConflictEdgeSeverity; label: string }[] = [
    { severity: "hard_block", label: "Hard block" },
    { severity: "review_required", label: "Review required" },
    { severity: "ordering", label: "Ordering" },
    { severity: "info", label: "Info" },
  ];
</script>

<div class="ser-tree-legend" role="list" aria-label="Series tree legend">
  <span class="ser-tree-legend__item" role="listitem">
    <span class="ser-tree-legend__swatch ser-tree-legend__swatch--active" aria-hidden="true"></span>
    Active lane
  </span>
  <span class="ser-tree-legend__item" role="listitem">
    <svg class="ser-tree-legend__mark" viewBox="0 0 24 8" aria-hidden="true">
      <path class="ser-tree-legend__chain" d="M2 4 H22" />
    </svg>
    Chain
  </span>
  <span class="ser-tree-legend__item" role="listitem">
    <svg class="ser-tree-legend__mark" viewBox="0 0 24 8" aria-hidden="true">
      <path class="ser-tree-legend__fork" d="M2 4 L10 4 L10 2 L22 2" />
    </svg>
    Fork
  </span>
  <span class="ser-tree-legend__item" role="listitem">
    <svg class="ser-tree-legend__mark" viewBox="0 0 24 8" aria-hidden="true">
      <path class="ser-tree-legend__merge" d="M2 6 Q12 -2 22 6" />
    </svg>
    Merge
  </span>
  {#each severityRows as row (row.severity)}
    {#if presentSeverities.has(row.severity)}
      <span class="ser-tree-legend__item ser-tree-legend__item--conflict" role="listitem">
        <span
          class={"ser-tree-legend__swatch ser-tree-legend__swatch--" + row.severity}
          aria-hidden="true"
        ></span>
        {row.label}
      </span>
    {/if}
  {/each}
</div>

<style>
  .ser-tree-legend {
    display: inline-flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.25rem 0.5rem;
    background: color-mix(in oklab, var(--surface) 92%, transparent);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.6875rem;
    color: var(--text-secondary);
    backdrop-filter: blur(6px);
    flex-wrap: wrap;
  }

  .ser-tree-legend__item {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .ser-tree-legend__swatch {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    border: 1px solid var(--border);
  }

  .ser-tree-legend__swatch--active {
    background: color-mix(in oklab, var(--series-active) 25%, var(--surface));
    border-color: color-mix(in oklab, var(--series-active) 60%, var(--border));
  }

  .ser-tree-legend__mark {
    width: 22px;
    height: 8px;
  }

  .ser-tree-legend__mark path {
    fill: none;
    stroke-width: 1.6;
    stroke-linecap: round;
  }

  .ser-tree-legend__chain {
    stroke: var(--border-strong);
  }

  .ser-tree-legend__fork {
    stroke: color-mix(in oklab, var(--series-active) 65%, var(--border-strong));
  }

  .ser-tree-legend__merge {
    stroke: color-mix(in oklab, var(--series-merged) 55%, var(--border-strong));
    stroke-dasharray: 3 2;
  }

  .ser-tree-legend__swatch--hard_block {
    background: var(--series-error, #d64545);
    border-color: var(--series-error, #d64545);
  }

  .ser-tree-legend__swatch--review_required {
    background: color-mix(in oklab, var(--series-error, #d64545) 55%, var(--border-strong));
    border-color: color-mix(in oklab, var(--series-error, #d64545) 70%, var(--border-strong));
  }

  .ser-tree-legend__swatch--ordering {
    background: color-mix(in oklab, var(--warning, #d69d45) 55%, var(--border-strong));
    border-color: color-mix(in oklab, var(--warning, #d69d45) 70%, var(--border-strong));
  }

  .ser-tree-legend__swatch--info {
    background: transparent;
    border-color: var(--text-muted);
    border-style: dashed;
  }
</style>
