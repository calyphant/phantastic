<script lang="ts">
  import type { PositionedConflictEdge } from "./lane-layout";

  /**
   * Undirected conflict edge between two migrations. Severity-weighted
   * stroke (hard_block = thickest and reddest; info = thinnest and
   * softest). Includes a small severity glyph at the midpoint so a
   * reviewer glancing at the tree can prioritize what to open.
   */
  interface Props {
    edge: PositionedConflictEdge;
  }

  let { edge }: Props = $props();

  const d = $derived(`M${edge.from.x} ${edge.from.y} L${edge.to.x} ${edge.to.y}`);
</script>

<g class="conflict-edge conflict-edge--{edge.severity}" data-conflict-edge={edge.key}>
  <path class="conflict-edge__line" {d} fill="none" />
  <g class="conflict-edge__glyph" transform="translate({edge.midpoint.x} {edge.midpoint.y})">
    <circle r="5" />
    <text text-anchor="middle" dominant-baseline="middle" y="0">!</text>
  </g>
  <title>{`${edge.conflictType} · ${edge.severity} · ${edge.code}`}</title>
</g>

<style>
  .conflict-edge__line {
    fill: none;
    stroke-linecap: round;
    pointer-events: none;
  }

  .conflict-edge__glyph text {
    font-size: 8px;
    font-weight: 700;
    fill: var(--surface);
    pointer-events: none;
  }

  .conflict-edge__glyph circle {
    stroke: var(--surface);
    stroke-width: 1;
    pointer-events: none;
  }

  .conflict-edge--hard_block .conflict-edge__line {
    stroke: var(--series-error, #d64545);
    stroke-width: 2.4;
  }

  .conflict-edge--hard_block .conflict-edge__glyph circle {
    fill: var(--series-error, #d64545);
  }

  .conflict-edge--review_required .conflict-edge__line {
    stroke: color-mix(in oklab, var(--series-error, #d64545) 55%, var(--border-strong));
    stroke-width: 1.8;
  }

  .conflict-edge--review_required .conflict-edge__glyph circle {
    fill: color-mix(in oklab, var(--series-error, #d64545) 55%, var(--border-strong));
  }

  .conflict-edge--ordering .conflict-edge__line {
    stroke: color-mix(in oklab, var(--warning, #d69d45) 55%, var(--border-strong));
    stroke-width: 1.4;
    stroke-dasharray: 4 3;
  }

  .conflict-edge--ordering .conflict-edge__glyph circle {
    fill: color-mix(in oklab, var(--warning, #d69d45) 60%, var(--border-strong));
  }

  .conflict-edge--info .conflict-edge__line {
    stroke: var(--text-muted);
    stroke-width: 1;
    stroke-dasharray: 2 3;
    opacity: 0.7;
  }

  .conflict-edge--info .conflict-edge__glyph circle {
    fill: var(--text-muted);
  }
</style>
