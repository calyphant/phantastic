<script lang="ts">
  // Static color legend for the series tree canvas. Kept as its own component
  // so the tree canvas doesn't have to know legend layout; a future filter
  // wiring (plan § 6.1) can promote the swatches to interactive toggles
  // without touching the canvas paint layer.
</script>

<div class="ser-tree-legend" role="list" aria-label="Series status legend">
  <span class="ser-tree-legend__item" role="listitem">
    <span class="ser-tree-legend__swatch ser-tree-legend__swatch--active" aria-hidden="true"></span>
    Active
  </span>
  <span class="ser-tree-legend__item" role="listitem">
    <span class="ser-tree-legend__swatch ser-tree-legend__swatch--archived" aria-hidden="true"
    ></span>
    Archived
  </span>
  <span class="ser-tree-legend__item" role="listitem">
    <span class="ser-tree-legend__swatch ser-tree-legend__swatch--merged" aria-hidden="true"></span>
    Merged
  </span>
  <span class="ser-tree-legend__item" role="listitem">
    <span class="ser-tree-legend__swatch ser-tree-legend__swatch--abandoned" aria-hidden="true"
    ></span>
    Abandoned
  </span>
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
    background: var(--series-active);
    border-color: var(--series-active);
  }

  .ser-tree-legend__swatch--archived {
    background: color-mix(in oklab, var(--series-archived) 40%, transparent);
    border-color: var(--series-archived);
  }

  .ser-tree-legend__swatch--merged {
    background: color-mix(in oklab, var(--series-merged) 40%, transparent);
    border-color: var(--series-merged);
  }

  .ser-tree-legend__swatch--abandoned {
    background: transparent;
    border-style: dashed;
    border-color: var(--series-abandoned);
  }
</style>
