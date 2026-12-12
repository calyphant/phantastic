<script lang="ts">
  import "@xyflow/svelte/dist/style.css";
  import {
    Background,
    Controls,
    MarkerType,
    SvelteFlow,
    type Edge,
    type Node,
  } from "@xyflow/svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { BranchGraph } from "#lib/domain/migrations/branches.ts";
  import {
    createLayoutWorker,
    DiagramLayout,
    type DiagramGraph,
    type Placement,
  } from "#lib/features/schema/diagram/layout.ts";
  import { m } from "#paraglide/messages.js";
  import { branchDiagramGraph, MAX_BRANCH_NODES } from "./canvas.ts";
  import BranchCanvasNode, { type BranchNodeData } from "./BranchCanvasNode.svelte";
  import BranchEdge from "./BranchEdge.svelte";

  // The branches canvas (Phase 6 task 58, D24), loaded with a dynamic import so that neither
  // `@xyflow/svelte` nor the ELK worker is in the Timeline's bundle. ELK lays the graph out in
  // its own worker, which is terminated when the canvas leaves; the list view beside it is the
  // keyboard and screen-reader path, which the description names.

  let {
    graph,
    onSelect,
    createWorker = createLayoutWorker,
  }: {
    graph: BranchGraph;
    /** Open the branch panel for the node's series. */
    onSelect: (seriesId: string) => void;
    /** A spec passes its own worker. */
    createWorker?: () => Worker;
  } = $props();

  const id = $props.id();

  // svelte-ignore state_referenced_locally
  const layout = new DiagramLayout(createWorker);
  $effect(() => () => layout.destroy());

  let attempt = $state(0);
  let placed = $state<"idle" | "loading" | "ready" | "failed">("idle");
  let nodes = $state.raw<Node<BranchNodeData>[]>([]);
  let placement = $state.raw<{ graph: DiagramGraph; at: Placement } | null>(null);
  /** The node under the pointer or holding focus: its edges are marked, the rest dimmed. */
  let active = $state<string | null>(null);

  const tooMany = $derived(graph.nodes.length > MAX_BRANCH_NODES);
  const diagram = $derived<DiagramGraph | null>(tooMany ? null : branchDiagramGraph(graph));
  const nodeTypes = { branch: BranchCanvasNode };
  const edgeTypes = { routed: BranchEdge };
  const onactive = (nodeId: string | null) => (active = nodeId);

  const edges = $derived.by<Edge[]>(() => {
    if (!placement) return [];
    const { graph: drawn, at } = placement;
    const heights = new Map(drawn.nodes.map((n) => [n.id, n.height]));
    const kinds = new Map(graph.edges.map((e) => [e.id, e.kind]));
    return drawn.edges.map((edge) => {
      const touches = edge.source === active || edge.target === active;
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        type: "routed",
        data: {
          points: at.edges[edge.id] ?? [],
          height: heights.get(edge.source) ?? 0,
          state: active === null ? "normal" : touches ? "active" : "dim",
          kind: kinds.get(edge.id) ?? "chain",
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 16,
          height: 16,
          color:
            kinds.get(edge.id) === "conflict"
              ? "var(--destructive)"
              : touches
                ? "var(--primary)"
                : "var(--text-secondary)",
        },
        zIndex: touches ? 1 : 0,
        ariaLabel: `${kinds.get(edge.id) ?? "chain"} edge`,
      };
    });
  });

  $effect(() => {
    const next = diagram;
    void attempt;
    if (!next) {
      nodes = [];
      placement = null;
      placed = "idle";
      return;
    }
    let live = true;
    placed = "loading";
    layout.run(next).then(
      (at) => {
        if (!live) return;
        nodes = graph.nodes.map((node) => ({
          id: node.id,
          type: "branch",
          position: at.nodes[node.id] ?? { x: 0, y: 0 },
          width: node.kind === "series" ? 220 : 200,
          height: node.kind === "series" ? 44 : 40,
          draggable: false,
          selectable: false,
          data: { ...node, onSelect, onactive },
        }));
        placement = { graph: next, at };
        active = null;
        placed = "ready";
      },
      () => {
        if (live) placed = "failed";
      }
    );
    return () => {
      live = false;
    };
  });
</script>

<div class="grid gap-3" data-testid="branch-canvas">
  {#if graph.nodes.length === 0}
    <p class="text-sm text-text-secondary" data-testid="branch-canvas-empty">
      {m.branches_canvas_empty()}
    </p>
  {:else if tooMany}
    <Alert.Root data-testid="branch-canvas-too-many">
      <Alert.Title>{m.branches_canvas_too_many_title({ count: graph.nodes.length })}</Alert.Title>
      <Alert.Description
        >{m.branches_canvas_too_many({ limit: MAX_BRANCH_NODES })}</Alert.Description
      >
    </Alert.Root>
  {:else if placed === "failed"}
    <Alert.Root variant="destructive" data-testid="branch-canvas-failed">
      <Alert.Title>{m.branches_canvas_failed()}</Alert.Title>
      <Alert.Description>
        <Button size="sm" variant="outline" onclick={() => attempt++}
          >{m.branches_canvas_retry()}</Button
        >
      </Alert.Description>
    </Alert.Root>
  {:else}
    <p id={`${id}-desc`} class="text-sm text-text-secondary">
      {m.branches_canvas_description({ count: graph.nodes.length })}
    </p>
    <div
      role="group"
      aria-label={m.branches_canvas_label()}
      aria-describedby={`${id}-desc`}
      aria-busy={placed !== "ready"}
      class="h-[min(80vh,900px)] min-h-[600px] overflow-hidden rounded-md border [--xy-background-color:var(--background)] [--xy-controls-button-background-color:var(--surface)]"
    >
      {#if placed === "ready"}
        <SvelteFlow
          bind:nodes
          {edges}
          {nodeTypes}
          {edgeTypes}
          fitView
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          minZoom={0.1}
          colorMode="system"
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls showLock={false} />
        </SvelteFlow>
      {:else}
        <p class="p-4 text-sm text-text-secondary" role="status">
          {m.branches_canvas_loading()}
        </p>
      {/if}
    </div>
  {/if}
</div>
