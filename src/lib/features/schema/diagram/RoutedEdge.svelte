<script lang="ts">
  import { BaseEdge, type Edge, type EdgeProps } from "@xyflow/svelte";

  // A foreign key drawn along the route ELK chose, so parallel keys keep apart and can be followed.
  // Without a route (ELK gave none), a key to its own table loops over the node and any other goes
  // straight. Hovering or focusing a table marks its keys and dims the rest.

  type Data = {
    points: { x: number; y: number }[];
    height: number;
    state: "normal" | "active" | "dim";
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
    data?.state === "active"
      ? "stroke: var(--primary); stroke-width: 2;"
      : data?.state === "dim"
        ? "opacity: 0.15;"
        : "stroke: var(--text-secondary); stroke-width: 1.25;"
  );
</script>

<BaseEdge {path} {markerEnd} {style} />
