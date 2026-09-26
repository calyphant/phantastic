<script lang="ts">
  import type { PositionedMergeArc } from "./lane-layout";

  /**
   * Merge arc = a merged series head → its target migration in another
   * lane. Painted as a quadratic Bezier so the reader reads "arc" rather
   * than "line" — visually distinct from fork edges (which are straight
   * orthogonal). A small dot at the target end sells the "landed here"
   * reading without a full arrowhead.
   */
  interface Props {
    arc: PositionedMergeArc;
  }

  let { arc }: Props = $props();

  const d = $derived(
    `M${arc.from.x} ${arc.from.y} Q${arc.control.x} ${arc.control.y}, ${arc.to.x} ${arc.to.y}`
  );
</script>

<g class="merge-arc" data-merge-arc={arc.key}>
  <path class="merge-arc__path" {d} fill="none" />
  <circle class="merge-arc__dot" cx={arc.to.x} cy={arc.to.y} r="3.5" />
</g>

<style>
  .merge-arc__path {
    stroke: color-mix(in oklab, var(--series-merged) 55%, var(--border-strong));
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-dasharray: 6 4;
    pointer-events: none;
  }

  .merge-arc__dot {
    fill: color-mix(in oklab, var(--series-merged) 70%, var(--surface));
    stroke: color-mix(in oklab, var(--series-merged) 90%, var(--border-strong));
    stroke-width: 1;
    pointer-events: none;
  }
</style>
