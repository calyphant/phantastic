import type { ElkNode } from "elkjs/lib/elk-api.js";
import elkWorkerUrl from "elkjs/lib/elk-worker.min.js?url";
import type { SchemaSnapshotOutput } from "#lib/api/index.ts";

// The diagram's graph (Phase 5 task 24, D6): tables, views and materialized views of one schema
// with their key columns, and an edge for each foreign key, self references and cycles included.
// A foreign key into another schema, or to a relation the filter hides, ends at a stub node that
// names it. ELK places the nodes in its own worker, off the main thread; this module imports only
// the worker's URL and ELK's types.

/** Above this many relations the diagram asks for a name filter before drawing (C28). */
export const MAX_DIAGRAM_RELATIONS = 200;
/** Key columns shown on a node before "and N more". */
const MAX_KEYS = 6;
const NODE_WIDTH = 220;
const HEADER = 40;
const ROW = 20;

type Table = SchemaSnapshotOutput["tables"][number];
type DiagramKind = Table["kind"] | "stub";

type DiagramKey = {
  name: string;
  primary: boolean;
  foreign: boolean;
};

type DiagramNode = {
  id: string;
  name: string;
  schema: string;
  kind: DiagramKind;
  keys: DiagramKey[];
  /** Key columns not shown. */
  moreKeys: number;
  width: number;
  height: number;
};

/** What a node on the flow carries: the relation, its page, and the schema drawn. */
export type RelationData = DiagramNode & {
  href: string | null;
  current: string;
  /** Marks this relation's keys while the pointer or focus is on it. */
  onactive: (id: string | null) => void;
};

interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  /** The constraint's name, or its columns when it has none. */
  label: string;
}

export interface DiagramGraph {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

type Point = { x: number; y: number };

/** Where ELK put each node (its top-left corner) and the route it drew for each edge. */
export interface Placement {
  nodes: Record<string, Point>;
  /** Start, bends and end of each edge, in the nodes' coordinates. */
  edges: Record<string, Point[]>;
}

const idOf = (schema: string, name: string) => `${schema}.${name}`;

function keysOf(table: Table): DiagramKey[] {
  const primary = new Set(table.primary_key ?? []);
  const foreign = new Set((table.foreign_keys ?? []).flatMap((fk) => fk.columns));
  const names = [...primary, ...[...foreign].filter((n) => !primary.has(n))];
  return names.map((name) => ({ name, primary: primary.has(name), foreign: foreign.has(name) }));
}

const heightFor = (keys: number) => HEADER + Math.min(keys, MAX_KEYS + 1) * ROW;

/**
 * The relations the diagram draws: this schema's, without partitions, which the list hides by
 * default too and which would bury their parent among copies of it.
 */
export function drawable(snapshot: SchemaSnapshotOutput, schema: string): Table[] {
  return snapshot.tables.filter((t) => t.schema === schema && !t.partition_of);
}

/** The relations the filter keeps, by a case-insensitive substring of the name. */
export function matching(tables: readonly Table[], filter: string): Table[] {
  const needle = filter.trim().toLowerCase();
  return needle === "" ? [...tables] : tables.filter((t) => t.name.toLowerCase().includes(needle));
}

/**
 * The nodes in the list's order (`order`, names), any the list does not name after them by name,
 * so keyboard focus moves through the diagram as it does through the list.
 */
export function buildGraph(
  snapshot: SchemaSnapshotOutput,
  schema: string,
  order: readonly string[],
  filter = ""
): DiagramGraph {
  const rank = new Map(order.map((name, i) => [name, i]));
  const kept = matching(drawable(snapshot, schema), filter).sort(
    (a, b) =>
      (rank.get(a.name) ?? Infinity) - (rank.get(b.name) ?? Infinity) ||
      a.name.localeCompare(b.name)
  );

  const nodes: DiagramNode[] = kept.map((table) => {
    const keys = keysOf(table);
    return {
      id: idOf(schema, table.name),
      name: table.name,
      schema,
      kind: table.kind,
      keys: keys.slice(0, MAX_KEYS),
      moreKeys: Math.max(0, keys.length - MAX_KEYS),
      width: NODE_WIDTH,
      height: heightFor(keys.length),
    };
  });
  const shown = new Set(nodes.map((n) => n.id));
  const stubs = new Map<string, DiagramNode>();
  const edges: DiagramEdge[] = [];

  for (const table of kept) {
    (table.foreign_keys ?? []).forEach((fk, index) => {
      const target = idOf(fk.ref_schema ?? schema, fk.ref_table);
      if (!shown.has(target) && !stubs.has(target)) {
        stubs.set(target, {
          id: target,
          name: fk.ref_table,
          schema: fk.ref_schema ?? schema,
          kind: "stub",
          keys: [],
          moreKeys: 0,
          width: NODE_WIDTH,
          height: HEADER,
        });
      }
      edges.push({
        id: `${idOf(schema, table.name)}:${fk.name ?? index}`,
        source: idOf(schema, table.name),
        target,
        label: fk.name ?? fk.columns.join(", "),
      });
    });
  }
  return { nodes: [...nodes, ...stubs.values()], edges };
}

/** The graph as ELK reads it: layered, left to right, edges routed around nodes. */
export function elkGraphOf(graph: DiagramGraph): ElkNode {
  return {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.spacing.nodeNode": "40",
      "elk.layered.spacing.nodeNodeBetweenLayers": "80",
      "elk.edgeRouting": "ORTHOGONAL",
      // Room between parallel routes, so one foreign key can be followed by eye.
      "elk.spacing.edgeEdge": "14",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "14",
      "elk.layered.spacing.edgeNodeBetweenLayers": "24",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
    },
    children: graph.nodes.map((n) => ({ id: n.id, width: n.width, height: n.height })),
    edges: graph.edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  };
}

/** ELK's worker protocol, as `elk-api.js` speaks it; this module talks to the worker directly. */
type ElkRequest =
  | { id: number; cmd: "register"; algorithms: string[] }
  | { id: number; cmd: "layout"; graph: ElkNode; layoutOptions: object; options: object };
type ElkReply = { id: number; data?: ElkNode; error?: unknown };

const REGISTER_ID = 0;

const messageOf = (error: unknown) =>
  error instanceof Error
    ? error.message
    : typeof error === "object" && error !== null && "message" in error
      ? String(error.message)
      : String(error);

/**
 * One diagram's layout worker: ELK's own worker build, so the layout runs off the main thread. A
 * newer `run` supersedes an older one, whose promise then never settles; `destroy` terminates the
 * worker and drops what is pending.
 */
export class DiagramLayout {
  #worker: Worker | null = null;
  #next = REGISTER_ID;
  #pending = new Map<number, { resolve: (p: Placement) => void; reject: (e: Error) => void }>();
  readonly #create: () => Worker;

  constructor(create: () => Worker) {
    this.#create = create;
  }

  run(graph: DiagramGraph): Promise<Placement> {
    if (graph.nodes.length === 0) return Promise.resolve({ nodes: {}, edges: {} });
    const worker = (this.#worker ??= this.#start());
    const id = ++this.#next;
    // Only the newest answer is wanted.
    this.#pending.clear();
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      worker.postMessage({
        id,
        cmd: "layout",
        graph: elkGraphOf(graph),
        layoutOptions: {},
        options: {},
      } satisfies ElkRequest);
    });
  }

  destroy(): void {
    this.#worker?.terminate();
    this.#worker = null;
    this.#pending.clear();
  }

  #start(): Worker {
    const worker = this.#create();
    worker.onmessage = (event: MessageEvent<ElkReply>) => {
      const reply = event.data;
      const waiting = this.#pending.get(reply.id);
      if (!waiting) return;
      this.#pending.delete(reply.id);
      if (reply.error !== undefined || !reply.data) {
        waiting.reject(new Error(messageOf(reply.error)));
        return;
      }
      waiting.resolve(placementOf(reply.data));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      for (const waiting of this.#pending.values()) waiting.reject(new Error(event.message));
      this.#pending.clear();
      // A worker that failed to load cannot be reused; the next run starts another.
      this.#worker?.terminate();
      this.#worker = null;
    };
    // The worker knows no algorithm until one is registered; requests queue behind this one.
    worker.postMessage({
      id: REGISTER_ID,
      cmd: "register",
      algorithms: ["layered"],
    } satisfies ElkRequest);
    return worker;
  }
}

/** The nodes' corners and the edges' routes from ELK's answer. */
export function placementOf(placed: ElkNode): Placement {
  const placement: Placement = { nodes: {}, edges: {} };
  for (const child of placed.children ?? []) {
    placement.nodes[child.id] = { x: child.x ?? 0, y: child.y ?? 0 };
  }
  for (const edge of placed.edges ?? []) {
    const section = edge.sections?.[0];
    if (!section) continue;
    placement.edges[edge.id] = [
      section.startPoint,
      ...(section.bendPoints ?? []),
      section.endPoint,
    ];
  }
  return placement;
}

/** ELK's worker build, served by Vite as an asset of its own. */
export const createLayoutWorker = () => new Worker(elkWorkerUrl);
