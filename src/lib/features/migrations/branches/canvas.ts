import type { DiagramGraph } from "#lib/features/schema/diagram/layout.ts";
import type { BranchGraph, BranchNode } from "#lib/domain/migrations/branches.ts";

// The branches canvas (Phase 6 task 58, D24): the branch graph as ELK reads it, layered left to
// right. Series nodes are the lane headers; migration nodes are the lane spines. The canvas never
// draws more than the limit: above it the list view is the way to see the branches (C28).

/** Above this many nodes the canvas asks for the list view instead of drawing (C28). */
export const MAX_BRANCH_NODES = 300;

const SERIES_WIDTH = 220;
const SERIES_HEIGHT = 44;
const MIGRATION_WIDTH = 200;
const MIGRATION_HEIGHT = 40;

const sizeOf = (node: BranchNode): { width: number; height: number } =>
  node.kind === "series"
    ? { width: SERIES_WIDTH, height: SERIES_HEIGHT }
    : { width: MIGRATION_WIDTH, height: MIGRATION_HEIGHT };

/** The branch graph as a diagram graph, with an edge label naming its kind. Only the id, width and
 * height reach ELK; the relation fields (`kind`, `keys`, `schema`) are unused here, so a series
 * reads as a table and a migration as a view. */
export function branchDiagramGraph(graph: BranchGraph): DiagramGraph {
  return {
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      name: node.label,
      schema: "",
      kind: node.kind === "series" ? "table" : "view",
      keys: [],
      moreKeys: 0,
      ...sizeOf(node),
    })),
    edges: graph.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.kind,
    })),
  };
}
