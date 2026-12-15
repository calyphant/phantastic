<script lang="ts">
  import { BaseEdge, type Edge, type EdgeProps } from "@xyflow/svelte";
  import type { BranchEdgeKind } from "#lib/domain/migrations/branches.ts";

  // A branch edge drawn along the route ELK chose (Phase 6 task 58, D24): conflict edges are
  // red, lineage is dashed, merge arcs take the primary colour, the rest are neutral. Without a
  // route, an edge goes straight. Hovering or focusing a node marks its edges and dims the rest.

  type Data = {
    points: { x: number; y: number }[];
    height: number;
    state: "normal" | "active" | "dim";
    kind: BranchEdgeKind;
  };
  let {
    source,
    target,
    sourceX,
    sourceY,
    targetX,
    targetY,
    data,
    markerEnd,
  }: EdgeProps<Edge<Data>> = $props();

  const GAP = 16;
  const path = $derived.by(() => {
    const points = data?.points ?? [];
    if (points.length >= 2) {
      return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
    }
    if (source === target) {
      const top = sourceY - (data?.height ?? 40) / 2 - GAP;
      return `M ${sourceX} ${sourceY} L ${sourceX + GAP} ${sourceY} L ${sourceX + GAP} ${top} L ${targetX - GAP} ${top} L ${targetX - GAP} ${targetY} L ${targetX} ${targetY}`;
    }
    return `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`;
  });
  const style = $derived(
    data?.state === "dim"
      ? "opacity: 0.15;"
      : data?.kind === "conflict"
        ? "stroke: var(--destructive); stroke-width: 2;"
        : data?.kind === "merge"
          ? "stroke: var(--primary); stroke-width: 2;"
          : data?.kind === "lineage"
            ? "stroke: var(--text-secondary); stroke-width: 1.25; stroke-dasharray: 5 4;"
            : data?.state === "active"
              ? "stroke: var(--primary); stroke-width: 2;"
              : "stroke: var(--text-secondary); stroke-width: 1.25;"
  );
</script>

<BaseEdge {path} {markerEnd} {style} />
