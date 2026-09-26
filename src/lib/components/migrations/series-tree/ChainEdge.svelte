<script lang="ts">
  import type { PositionedChainEdge } from "./lane-layout";

  /**
   * Chain edge = migration.parent_id → migration.id inside one lane.
   * Paints as a soft orthogonal line, color-tinted by the child status
   * so the reader can scan a lane top-to-bottom and see progress.
   */
  interface Props {
    edge: PositionedChainEdge;
  }

  let { edge }: Props = $props();

  const d = $derived(
    edge.points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ")
  );

  const statusClass = $derived(`chain-edge chain-edge--${edge.childStatus}`);
</script>

<path class={statusClass} {d} fill="none" />

<style>
  .chain-edge {
    stroke: var(--border-strong);
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
  }

  .chain-edge--applied {
    stroke: color-mix(in oklab, var(--series-active) 45%, var(--border-strong));
  }

  .chain-edge--failed {
    stroke: color-mix(in oklab, var(--series-error, #d64545) 60%, var(--border-strong));
  }

  .chain-edge--skipped,
  .chain-edge--superseded {
    stroke: var(--border);
    stroke-dasharray: 3 3;
    opacity: 0.6;
  }
</style>
