<script lang="ts">
  import type { PositionedForkEdge } from "./lane-layout";

  /**
   * Fork edge = one lane's migration → another lane's first migration
   * (or header when the child lane is empty). Solid line, tinted by the
   * child series's status. Distinct from merge arcs (curved) and chain
   * edges (single-lane orthogonal).
   */
  interface Props {
    edge: PositionedForkEdge;
  }

  let { edge }: Props = $props();

  const d = $derived(
    edge.points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ")
  );

  const statusClass = $derived(`fork-edge fork-edge--${edge.childStatus}`);
</script>

<path class={statusClass} {d} fill="none" />

<style>
  .fork-edge {
    stroke: var(--border-strong);
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
  }

  .fork-edge--active {
    stroke: color-mix(in oklab, var(--series-active) 65%, var(--border-strong));
  }

  .fork-edge--archived {
    stroke: color-mix(in oklab, var(--series-archived) 55%, var(--border-strong));
    opacity: 0.85;
  }

  .fork-edge--merged {
    stroke: color-mix(in oklab, var(--series-merged) 60%, var(--border-strong));
  }

  .fork-edge--abandoned {
    stroke: color-mix(in oklab, var(--series-abandoned) 45%, var(--border-strong));
    stroke-dasharray: 3 5;
    opacity: 0.7;
  }
</style>
