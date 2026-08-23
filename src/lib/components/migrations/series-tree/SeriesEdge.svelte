<script lang="ts">
  import type { PositionedEdge } from "./layout";

  /**
   * Orthogonal-elbow SVG edge, extracted from SeriesTreeCanvas so paint code
   * stays focused. Pure — takes a positioned edge and derives its `d`
   * attribute. Styling is scoped here (Svelte styles don't cascade across
   * component boundaries).
   */
  interface Props {
    edge: PositionedEdge;
  }

  let { edge }: Props = $props();

  const d = $derived(edge.points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" "));
</script>

<path class="ser-tree__edge" class:ser-tree__edge--external={edge.isExternal} {d} fill="none" />

<style>
  .ser-tree__edge {
    stroke: var(--border-strong);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .ser-tree__edge--external {
    stroke-dasharray: 4 4;
    stroke: var(--text-muted);
    opacity: 0.6;
  }
</style>
