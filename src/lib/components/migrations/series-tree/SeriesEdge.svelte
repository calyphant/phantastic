<script lang="ts">
  import type { PositionedEdge } from "./layout";

  /**
   * Orthogonal-elbow SVG edge, extracted from SeriesTreeCanvas per plan § 3.
   *
   * Color inherits from the child series's status (plan § 4.4) so the branch
   * a viewer reads down the tree carries its own status hue. Merged edges
   * additionally get a dashed mid-segment and a small merge glyph near the
   * target end so the "this branch was folded in" reading is unmistakable.
   */
  interface Props {
    edge: PositionedEdge;
  }

  let { edge }: Props = $props();

  const d = $derived(edge.points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" "));

  const statusClass = $derived(
    edge.isExternal
      ? "ser-tree__edge--external"
      : edge.childStatus
        ? `ser-tree__edge--${edge.childStatus}`
        : ""
  );

  const isMerged = $derived(!edge.isExternal && edge.childStatus === "merged");

  /**
   * Merge glyph anchor: the elbow point just before the target so the icon
   * sits inside the corner where the child stub meets the parent lane.
   * `points` is always 4 for TB/BT/LR/RL edges; index [2] is the second
   * elbow (the "just before entering the target node" hop).
   */
  const mergeAnchor = $derived(
    isMerged && edge.points.length >= 3 ? edge.points[edge.points.length - 2] : null
  );
</script>

<g class="ser-tree__edge-group" class:ser-tree__edge-group--merged={isMerged}>
  <path class="ser-tree__edge {statusClass}" {d} fill="none" />
  {#if mergeAnchor}
    {@const cx = mergeAnchor.x}
    {@const cy = mergeAnchor.y}
    <!-- Small "fold" glyph: a filled dot with a subtle chevron pointing at
         the target. Deliberately low-contrast so a busy graph doesn't feel
         noisy — the dashed mid-segment already carries most of the signal. -->
    <circle class="ser-tree__edge-merge-dot" {cx} {cy} r="3.5" />
  {/if}
</g>

<style>
  .ser-tree__edge {
    stroke: var(--border-strong);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* Status-derived hues. Alpha-blended against the neutral border so the
     tree doesn't turn into a rainbow when most branches share a status. */
  .ser-tree__edge--active {
    stroke: color-mix(in oklab, var(--series-active) 55%, var(--border-strong));
  }

  .ser-tree__edge--archived {
    stroke: color-mix(in oklab, var(--series-archived) 45%, var(--border-strong));
    opacity: 0.8;
  }

  .ser-tree__edge--merged {
    stroke: color-mix(in oklab, var(--series-merged) 60%, var(--border-strong));
    stroke-dasharray: 6 4;
  }

  .ser-tree__edge--abandoned {
    stroke: color-mix(in oklab, var(--series-abandoned) 45%, var(--border-strong));
    stroke-dasharray: 3 5;
    opacity: 0.6;
  }

  .ser-tree__edge--external {
    stroke: var(--text-muted);
    stroke-dasharray: 4 4;
    opacity: 0.6;
  }

  .ser-tree__edge-merge-dot {
    fill: color-mix(in oklab, var(--series-merged) 70%, var(--surface));
    stroke: var(--series-merged);
    stroke-width: 1;
  }
</style>
