<script lang="ts">
  import "@xyflow/svelte/dist/style.css";
  import { createQuery } from "@tanstack/svelte-query";
  import {
    Background,
    Controls,
    MarkerType,
    SvelteFlow,
    type Edge,
    type Node,
  } from "@xyflow/svelte";
  import { browserClient, getSchemaSnapshot, workspace } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaKeys } from "../keys.ts";
  import {
    buildGraph,
    createLayoutWorker,
    drawable,
    DiagramLayout,
    matching,
    MAX_DIAGRAM_RELATIONS,
    type DiagramGraph,
    type Placement,
    type RelationData,
  } from "./layout.ts";
  import RelationNode from "./RelationNode.svelte";
  import RoutedEdge from "./RoutedEdge.svelte";

  // The list's Diagram view (Phase 5 task 25, D6), loaded with a dynamic import so that neither
  // `@xyflow/svelte` nor the ELK worker is in the list's bundle. It reads the whole schema
  // (`GET /schema/{id}`) only here. Pan, zoom and fit come from the flow; the relations are links
  // in list order, and the List view is the accessible equivalent, which the description names.
  // Above 200 relations it asks for a name filter before drawing (C28).

  let {
    workspaceId,
    connectionId,
    schema,
    order,
    hrefOf,
    createWorker = createLayoutWorker,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    /** The list's relation names, in its order. */
    order: readonly string[];
    /** A relation's page, or null when this build has no table page. */
    hrefOf: ((name: string) => string) | null;
    /** A spec passes its own worker. */
    createWorker?: () => Worker;
  } = $props();

  const id = $props.id();
  const scope = $derived(workspace(workspaceId));
  const snapshot = createQuery(() => ({
    queryKey: schemaKeys.snapshot(scope, connectionId, schema),
    queryFn: ({ signal }) => getSchemaSnapshot(browserClient(scope), connectionId, schema, signal),
  }));

  // svelte-ignore state_referenced_locally
  const layout = new DiagramLayout(createWorker);
  $effect(() => () => layout.destroy());

  let filter = $state("");
  let attempt = $state(0);
  let placed = $state<"idle" | "loading" | "ready" | "failed">("idle");
  let nodes = $state.raw<Node<RelationData>[]>([]);
  let placement = $state.raw<{ graph: DiagramGraph; at: Placement } | null>(null);
  /** The table under the pointer or holding focus: its keys are marked, the rest dimmed. */
  let active = $state<string | null>(null);

  const relations = $derived(snapshot.data ? drawable(snapshot.data, schema) : []);
  const partitions = $derived(
    snapshot.data
      ? snapshot.data.tables.filter((t) => t.schema === schema && t.partition_of).length
      : 0
  );
  const shown = $derived(matching(relations, filter).length);
  const tooMany = $derived(shown > MAX_DIAGRAM_RELATIONS);
  const graph = $derived<DiagramGraph | null>(
    snapshot.data && !tooMany ? buildGraph(snapshot.data, schema, order, filter) : null
  );
  const nodeTypes = { relation: RelationNode };
  const edgeTypes = { routed: RoutedEdge };
  const onactive = (id: string | null) => (active = id);

  const edges = $derived.by<Edge[]>(() => {
    if (!placement) return [];
    const { graph: drawn, at } = placement;
    const heights = new Map(drawn.nodes.map((n) => [n.id, n.height]));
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
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 16,
          height: 16,
          color: touches ? "var(--primary)" : "var(--text-secondary)",
        },
        zIndex: touches ? 1 : 0,
        ariaLabel: edge.label,
      };
    });
  });

  $effect(() => {
    const next = graph;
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
        nodes = next.nodes.map((node) => ({
          id: node.id,
          type: "relation",
          position: at.nodes[node.id] ?? { x: 0, y: 0 },
          width: node.width,
          height: node.height,
          draggable: false,
          selectable: false,
          data: {
            ...node,
            current: schema,
            href: node.kind !== "stub" && hrefOf ? hrefOf(node.name) : null,
            onactive,
          },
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

<AsyncView query={snapshot}>
  {#snippet success(data)}
    <div class="grid gap-3" data-testid="schema-diagram">
      <div class="grid max-w-xs gap-1">
        <Label for={`${id}-filter`}>{m.diagram_filter()}</Label>
        <Input
          id={`${id}-filter`}
          type="search"
          autocomplete="off"
          bind:value={filter}
          data-testid="diagram-filter"
        />
      </div>

      {#if relations.length === 0}
        <p class="text-sm text-text-secondary" data-testid="diagram-empty">
          {m.diagram_empty({ schema })}
        </p>
      {:else if tooMany}
        <Alert.Root data-testid="diagram-too-many">
          <Alert.Title>{m.diagram_too_many_title({ count: shown })}</Alert.Title>
          <Alert.Description
            >{m.diagram_too_many({ limit: MAX_DIAGRAM_RELATIONS })}</Alert.Description
          >
        </Alert.Root>
      {:else if placed === "failed"}
        <Alert.Root variant="destructive" data-testid="diagram-failed">
          <Alert.Title>{m.diagram_failed()}</Alert.Title>
          <Alert.Description>
            <Button size="sm" variant="outline" onclick={() => attempt++}
              >{m.diagram_retry()}</Button
            >
          </Alert.Description>
        </Alert.Root>
      {:else}
        <p id={`${id}-desc`} class="text-sm text-text-secondary">
          {m.diagram_description({ count: shown })}
          {#if partitions > 0}{m.diagram_partitions({ count: partitions })}{/if}
        </p>
        <div
          role="group"
          aria-label={m.diagram_label({ schema })}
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
            <p class="p-4 text-sm text-text-secondary" role="status">{m.diagram_placing()}</p>
          {/if}
        </div>
      {/if}

      {#if data.unreadable_entities?.length}
        <section aria-labelledby={`${id}-unread`} data-testid="diagram-unreadable">
          <h2 id={`${id}-unread`} class="text-sm font-medium">{m.diagram_unreadable()}</h2>
          <ul class="grid gap-1 text-sm">
            {#each data.unreadable_entities as entity (`${entity.type}:${entity.name}`)}
              <li>
                <span class="font-mono">{entity.name}</span>:
                <span class="text-text-secondary">{m.diagram_unknown()}</span>
                <span class="text-xs text-text-secondary">({entity.reason})</span>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    </div>
  {/snippet}
</AsyncView>
