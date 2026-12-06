<script lang="ts">
  import { BaseEdge, type Edge, type EdgeProps } from "@xyflow/svelte";

  // A foreign key from a table to itself: out of the right side, over the top, and back in on
  // the left. A step edge between two handles of one node draws two loose stubs instead.

  let { sourceX, sourceY, targetX, targetY, data, markerEnd }: EdgeProps<Edge<{ height: number }>> =
    $props();

  const GAP = 16;
  const path = $derived.by(() => {
    const top = sourceY - (data?.height ?? 40) / 2 - GAP;
    return [
      `M ${sourceX} ${sourceY}`,
      `L ${sourceX + GAP} ${sourceY}`,
      `L ${sourceX + GAP} ${top}`,
      `L ${targetX - GAP} ${top}`,
      `L ${targetX - GAP} ${targetY}`,
      `L ${targetX} ${targetY}`,
    ].join(" ");
  });
</script>

<BaseEdge {path} {markerEnd} />
