import type { MigrationSeriesResponse, MigrationSeriesStatus } from "$lib/api/types";

/**
 * Series tree layout — pure, deterministic Reingold–Tilford tidy tree with a
 * post-transform that maps the canonical (parent-above, children-below) axes
 * onto the four page orientations.
 *
 * No DOM, no reactivity, no async: everything here is a pure function so the
 * rendering layer can be swapped (SVG today, canvas later per
 * plan/migrations/series.md § 11) without touching layout.
 */

export type Orientation = "TB" | "BT" | "LR" | "RL";

/**
 * The graph the layout draws:
 * - Every series is a node.
 * - Every non-root series has one edge back to the series that owns its
 *   `base_migration_id` (the fork-point migration).
 * - Series whose `base_migration_id` names a migration that isn't in any
 *   returned series are ORPHANS. They're rendered as roots and their parent
 *   edge points at a synthetic `external-base` anchor (isExternalBase = true)
 *   so the caller can label the fork lineage.
 */
export interface PositionedNode {
  id: string;
  /** Center X in tree coordinates (already orientation-mapped). */
  x: number;
  /** Center Y in tree coordinates (already orientation-mapped). */
  y: number;
  w: number;
  h: number;
  /** null for real roots; the parent series id (or an external-base id) otherwise. */
  parentId: string | null;
  depth: number;
  isRoot: boolean;
  isExternalBase: boolean;
  /** Original series row for the paint layer; null on external-base stubs. */
  series: MigrationSeriesResponse | null;
}

export interface PositionedEdge {
  sourceId: string;
  targetId: string;
  /** Polyline points, orientation-aware. Always ≥ 2 points; middle points are elbows. */
  points: ReadonlyArray<{ x: number; y: number }>;
  /** True when the source is a synthetic external-base stub. */
  isExternal: boolean;
  /**
   * The child series's status, forwarded to the paint layer so edges inherit
   * color from the branch they lead into (plan § 4.4). Null on edges into a
   * missing child (should not occur in practice) and never null on external
   * edges since the child is always a real series.
   */
  childStatus: MigrationSeriesStatus | null;
}

export interface LayoutBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PositionedTree {
  nodes: readonly PositionedNode[];
  edges: readonly PositionedEdge[];
  bounds: LayoutBounds;
  /** Child ids that were dropped as cycle participants (data anomaly). */
  droppedCycleEdges: readonly string[];
}

export interface LayoutOptions {
  orientation?: Orientation;
  /** Node width in the canonical axis (before orientation swap). */
  nodeWidth?: number;
  /** Node height in the canonical axis (before orientation swap). */
  nodeHeight?: number;
  /** Horizontal gap between sibling subtrees. */
  siblingGap?: number;
  /** Vertical gap between depth levels. */
  levelGap?: number;
}

const DEFAULTS = {
  orientation: "TB" as Orientation,
  nodeWidth: 160,
  nodeHeight: 64,
  siblingGap: 32,
  levelGap: 56,
};

/** Marker id prefix for synthetic external-base nodes. */
export const EXTERNAL_BASE_PREFIX = "__external-base__::";

interface InternalNode {
  id: string;
  parent: InternalNode | null;
  children: InternalNode[];
  series: MigrationSeriesResponse | null;
  isExternalBase: boolean;
  depth: number;
  /** Canonical X (before orientation swap). */
  x: number;
  /** Canonical Y (before orientation swap). */
  y: number;
  /** Reingold–Tilford scratch. */
  mod: number;
  prelim: number;
}

/**
 * Single-slot memo (plan § 5): a repeat call with the same `items` array
 * reference AND the same option values returns the cached PositionedTree.
 * Guards against multiple call sites re-running R–T when nothing changed.
 * Fine as a module singleton because `layoutSeriesTree` is a pure function
 * of its inputs.
 */
let memoItems: readonly MigrationSeriesResponse[] | null = null;
let memoOptionsKey: string | null = null;
let memoResult: PositionedTree | null = null;

function optionsSignature(
  orientation: Orientation,
  nodeWidth: number,
  nodeHeight: number,
  siblingGap: number,
  levelGap: number
): string {
  return `${orientation}|${nodeWidth}|${nodeHeight}|${siblingGap}|${levelGap}`;
}

/**
 * Compute layout for a series tree.
 *
 * @param items Series rows as returned by `GET /series/tree`.
 * @param options Sizing / orientation overrides.
 */
export function layoutSeriesTree(
  items: readonly MigrationSeriesResponse[],
  options: LayoutOptions = {}
): PositionedTree {
  const orientation = options.orientation ?? DEFAULTS.orientation;
  const nodeWidth = options.nodeWidth ?? DEFAULTS.nodeWidth;
  const nodeHeight = options.nodeHeight ?? DEFAULTS.nodeHeight;
  const siblingGap = options.siblingGap ?? DEFAULTS.siblingGap;
  const levelGap = options.levelGap ?? DEFAULTS.levelGap;

  const optionsKey = optionsSignature(orientation, nodeWidth, nodeHeight, siblingGap, levelGap);
  if (items === memoItems && optionsKey === memoOptionsKey && memoResult) {
    return memoResult;
  }

  if (items.length === 0) {
    const empty: PositionedTree = {
      nodes: [],
      edges: [],
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      droppedCycleEdges: [],
    };
    memoItems = items;
    memoOptionsKey = optionsKey;
    memoResult = empty;
    return empty;
  }

  const { forest, droppedCycleEdges } = buildForest(items);

  // Reingold–Tilford runs per rooted tree; forest gets stacked left-to-right
  // in canonical coordinates. `xOffset` slides each new tree past the last.
  let xOffset = 0;
  for (const root of forest) {
    firstWalk(root, siblingGap, nodeWidth);
    secondWalk(root, xOffset - root.prelim, 0);
    xOffset = maxCanonicalX(root) + nodeWidth + siblingGap;
  }

  // Canonical Y = depth * (nodeHeight + levelGap). Applied here so first/second
  // walk stays 1D — R–T only sizes the horizontal axis.
  const flatCanonical: InternalNode[] = [];
  for (const root of forest) collect(root, flatCanonical);
  for (const node of flatCanonical) {
    node.y = node.depth * (nodeHeight + levelGap);
  }

  const positioned = flatCanonical.map((node) =>
    toPositioned(node, orientation, nodeWidth, nodeHeight)
  );
  const nodeById = new Map<string, PositionedNode>();
  for (const node of positioned) nodeById.set(node.id, node);

  const edges: PositionedEdge[] = [];
  for (const node of positioned) {
    if (node.parentId == null) continue;
    const parent = nodeById.get(node.parentId);
    if (!parent) continue;
    edges.push({
      sourceId: parent.id,
      targetId: node.id,
      points: elbowPoints(parent, node, orientation),
      isExternal: parent.isExternalBase,
      childStatus: node.series?.status ?? null,
    });
  }

  const bounds = computeBounds(positioned);

  const result: PositionedTree = {
    nodes: positioned,
    edges,
    bounds,
    droppedCycleEdges,
  };
  memoItems = items;
  memoOptionsKey = optionsKey;
  memoResult = result;
  return result;
}

/**
 * Clear the layout memo. Test-only: consecutive `layoutSeriesTree` calls
 * with distinct-but-identity-different inputs already miss the cache, so
 * production code has no reason to invalidate.
 */
export function __resetLayoutMemoForTests(): void {
  memoItems = null;
  memoOptionsKey = null;
  memoResult = null;
}

/**
 * Build the rooted forest from a flat item list.
 *
 * Edges resolve via a `migration_id → series_id` index, populated from every
 * series's `head_migration`, `tail_migration`, and inline `migrations[]`. A
 * `base_migration_id` whose owning series isn't in `items` becomes a synthetic
 * `external-base` root the child hangs off of.
 *
 * Cycles (a series pointing back into its own subtree) are broken by dropping
 * the offending child edge and reattaching the child as a real root; the
 * dropped edge is reported so callers can log the anomaly.
 */
function buildForest(items: readonly MigrationSeriesResponse[]): {
  forest: InternalNode[];
  droppedCycleEdges: string[];
} {
  const migrationOwner = new Map<string, string>();
  for (const row of items) {
    if (row.head_migration) migrationOwner.set(row.head_migration.id, row.id);
    if (row.tail_migration) migrationOwner.set(row.tail_migration.id, row.id);
    for (const migration of row.migrations) {
      migrationOwner.set(migration.id, row.id);
    }
  }

  const nodes = new Map<string, InternalNode>();
  for (const row of items) {
    nodes.set(row.id, {
      id: row.id,
      parent: null,
      children: [],
      series: row,
      isExternalBase: false,
      depth: 0,
      x: 0,
      y: 0,
      mod: 0,
      prelim: 0,
    });
  }

  // Resolve each child → parent. Skip self-references; check for cycles below.
  const externalBases = new Map<string, InternalNode>();
  const parentByChild = new Map<string, string>();
  for (const row of items) {
    if (row.base_migration_id == null) continue;
    const ownerId = migrationOwner.get(row.base_migration_id);
    if (ownerId == null) {
      const stubId = `${EXTERNAL_BASE_PREFIX}${row.id}`;
      const stub: InternalNode = {
        id: stubId,
        parent: null,
        children: [],
        series: null,
        isExternalBase: true,
        depth: 0,
        x: 0,
        y: 0,
        mod: 0,
        prelim: 0,
      };
      externalBases.set(stubId, stub);
      parentByChild.set(row.id, stubId);
      continue;
    }
    if (ownerId === row.id) continue;
    parentByChild.set(row.id, ownerId);
  }

  // Cycle detection + break: repeatedly find any remaining cycle and drop the
  // lexicographically-smallest member's parent edge until the graph is acyclic.
  // Dropping one member per cycle (not both) keeps the surviving edges connected.
  const droppedCycleEdges = acyclize(parentByChild);

  // Attach children to parents (real series or external-base stubs).
  for (const [childId, parentId] of parentByChild) {
    const child = nodes.get(childId);
    if (!child) continue;
    const parent = nodes.get(parentId) ?? externalBases.get(parentId);
    if (!parent) continue;
    child.parent = parent;
    parent.children.push(child);
  }

  // Roots: every series without a parent, plus every external-base stub.
  const roots: InternalNode[] = [];
  for (const node of nodes.values()) {
    if (node.parent == null) roots.push(node);
  }
  for (const stub of externalBases.values()) roots.push(stub);

  // Sort siblings + roots deterministically by name so unrelated changes
  // don't cause the tree to shuffle.
  const nameOf = (n: InternalNode): string => {
    if (n.series) return n.series.name;
    if (n.isExternalBase && n.children[0]?.series) return n.children[0].series.name;
    return n.id;
  };
  const sortByName = (a: InternalNode, b: InternalNode) => nameOf(a).localeCompare(nameOf(b));
  roots.sort(sortByName);
  for (const node of nodes.values()) node.children.sort(sortByName);
  for (const stub of externalBases.values()) stub.children.sort(sortByName);

  for (const root of roots) assignDepth(root, 0);

  return { forest: roots, droppedCycleEdges };
}

function acyclize(parentByChild: Map<string, string>): string[] {
  const dropped: string[] = [];
  while (true) {
    const victim = findCycleVictim(parentByChild);
    if (victim == null) break;
    parentByChild.delete(victim);
    dropped.push(victim);
  }
  return dropped.sort();
}

/**
 * Find a child whose parent-walk enters a cycle. Returns the
 * lexicographically-smallest node in the discovered cycle so removal is
 * deterministic regardless of iteration order.
 */
function findCycleVictim(parentByChild: Map<string, string>): string | null {
  for (const start of [...parentByChild.keys()].sort()) {
    const seen = new Set<string>();
    const path: string[] = [];
    let current: string | undefined = start;
    while (current != null) {
      if (seen.has(current)) {
        const cycleStart = path.indexOf(current);
        // The cycle is `path.slice(cycleStart)`; drop the smallest member.
        const members = path.slice(cycleStart).sort();
        return members[0];
      }
      seen.add(current);
      path.push(current);
      current = parentByChild.get(current);
    }
  }
  return null;
}

function assignDepth(node: InternalNode, depth: number): void {
  node.depth = depth;
  for (const child of node.children) assignDepth(child, depth + 1);
}

/**
 * Reingold–Tilford first walk (post-order). Computes each node's `prelim`
 * and `mod` so siblings and cousins never overlap in canonical X. O(n²) form
 * is fine at n ≤ ~500.
 */
function firstWalk(node: InternalNode, siblingGap: number, nodeWidth: number): void {
  if (node.children.length === 0) {
    const left = leftSibling(node);
    node.prelim = left ? left.prelim + nodeWidth + siblingGap : 0;
    return;
  }
  for (const child of node.children) firstWalk(child, siblingGap, nodeWidth);
  const first = node.children[0];
  const last = node.children[node.children.length - 1];
  const midpoint = (first.prelim + last.prelim) / 2;
  const left = leftSibling(node);
  if (left) {
    node.prelim = left.prelim + nodeWidth + siblingGap;
    node.mod = node.prelim - midpoint;
    shiftSubtreeToAvoidOverlap(node, siblingGap, nodeWidth);
  } else {
    node.prelim = midpoint;
  }
}

function shiftSubtreeToAvoidOverlap(
  node: InternalNode,
  siblingGap: number,
  nodeWidth: number
): void {
  let left = leftSibling(node);
  while (left) {
    const overlap = contourOverlap(left, node, nodeWidth, siblingGap);
    if (overlap > 0) {
      node.prelim += overlap;
      node.mod += overlap;
    }
    left = leftSibling(left);
  }
}

function contourOverlap(
  left: InternalNode,
  right: InternalNode,
  nodeWidth: number,
  siblingGap: number
): number {
  const leftEdge = rightContour(left);
  const rightEdge = leftContour(right);
  let maxOverlap = 0;
  const depth = Math.min(leftEdge.length, rightEdge.length);
  for (let i = 0; i < depth; i++) {
    const gap = rightEdge[i] - leftEdge[i];
    const need = nodeWidth + siblingGap;
    if (gap < need) maxOverlap = Math.max(maxOverlap, need - gap);
  }
  return maxOverlap;
}

function rightContour(node: InternalNode): number[] {
  const contour: number[] = [];
  const walk = (n: InternalNode, mod: number, depth: number): void => {
    const x = n.prelim + mod;
    if (contour[depth] === undefined || x > contour[depth]) contour[depth] = x;
    for (const child of n.children) walk(child, mod + n.mod, depth + 1);
  };
  walk(node, 0, 0);
  return contour;
}

function leftContour(node: InternalNode): number[] {
  const contour: number[] = [];
  const walk = (n: InternalNode, mod: number, depth: number): void => {
    const x = n.prelim + mod;
    if (contour[depth] === undefined || x < contour[depth]) contour[depth] = x;
    for (const child of n.children) walk(child, mod + n.mod, depth + 1);
  };
  walk(node, 0, 0);
  return contour;
}

function leftSibling(node: InternalNode): InternalNode | null {
  const parent = node.parent;
  if (!parent) return null;
  const idx = parent.children.indexOf(node);
  return idx > 0 ? parent.children[idx - 1] : null;
}

/**
 * Second walk: propagate `mod` down so each node's final canonical X is its
 * prelim plus the sum of ancestor `mod`s, plus a per-tree horizontal shift.
 */
function secondWalk(node: InternalNode, shift: number, modSum: number): void {
  node.x = node.prelim + modSum + shift;
  for (const child of node.children) secondWalk(child, shift, modSum + node.mod);
}

function collect(node: InternalNode, out: InternalNode[]): void {
  out.push(node);
  for (const child of node.children) collect(child, out);
}

function maxCanonicalX(root: InternalNode): number {
  let max = root.x;
  const walk = (n: InternalNode): void => {
    if (n.x > max) max = n.x;
    for (const child of n.children) walk(child);
  };
  walk(root);
  return max;
}

/**
 * Orientation transform. Canonical layout is TB (parent above children); the
 * three other orientations are reflections / axis swaps on top.
 */
function toPositioned(
  node: InternalNode,
  orientation: Orientation,
  nodeWidth: number,
  nodeHeight: number
): PositionedNode {
  const cx = node.x;
  const cy = node.y;
  let x: number;
  let y: number;
  let w: number;
  let h: number;
  switch (orientation) {
    case "TB":
      x = cx;
      y = cy;
      w = nodeWidth;
      h = nodeHeight;
      break;
    case "BT":
      x = cx;
      y = -cy;
      w = nodeWidth;
      h = nodeHeight;
      break;
    case "LR":
      x = cy;
      y = cx;
      w = nodeHeight;
      h = nodeWidth;
      break;
    case "RL":
      x = -cy;
      y = cx;
      w = nodeHeight;
      h = nodeWidth;
      break;
  }
  return {
    id: node.id,
    x,
    y,
    w,
    h,
    parentId: node.parent?.id ?? null,
    depth: node.depth,
    isRoot: node.parent == null,
    isExternalBase: node.isExternalBase,
    series: node.series,
  };
}

/**
 * Orthogonal elbow between two positioned nodes. Anchors on the axis the
 * orientation grows along, so LR/RL produce horizontal elbows and TB/BT
 * produce vertical elbows without a special case in the paint code.
 */
function elbowPoints(
  parent: PositionedNode,
  child: PositionedNode,
  orientation: Orientation
): ReadonlyArray<{ x: number; y: number }> {
  const growsVertical = orientation === "TB" || orientation === "BT";
  if (growsVertical) {
    const parentEdgeY = orientation === "TB" ? parent.y + parent.h / 2 : parent.y - parent.h / 2;
    const childEdgeY = orientation === "TB" ? child.y - child.h / 2 : child.y + child.h / 2;
    const midY = (parentEdgeY + childEdgeY) / 2;
    return [
      { x: parent.x, y: parentEdgeY },
      { x: parent.x, y: midY },
      { x: child.x, y: midY },
      { x: child.x, y: childEdgeY },
    ];
  }
  const parentEdgeX = orientation === "LR" ? parent.x + parent.w / 2 : parent.x - parent.w / 2;
  const childEdgeX = orientation === "LR" ? child.x - child.w / 2 : child.x + child.w / 2;
  const midX = (parentEdgeX + childEdgeX) / 2;
  return [
    { x: parentEdgeX, y: parent.y },
    { x: midX, y: parent.y },
    { x: midX, y: child.y },
    { x: childEdgeX, y: child.y },
  ];
}

function computeBounds(nodes: readonly PositionedNode[]): LayoutBounds {
  if (nodes.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x - node.w / 2);
    minY = Math.min(minY, node.y - node.h / 2);
    maxX = Math.max(maxX, node.x + node.w / 2);
    maxY = Math.max(maxY, node.y + node.h / 2);
  }
  return { minX, minY, maxX, maxY };
}
