import type { MigrationExecutionStatus } from "#lib/api/types.ts";
import type {
  ChainEdge,
  ConflictEdgeVM,
  ForkEdge,
  MergeArc,
  MigrationNodeVM,
  SeriesLaneVM,
  SeriesTreeViewModel,
} from "#lib/domain/migrations/series-tree-view-model.ts";

/**
 * Canvas-side lane layout for the series tree.
 *
 * Canonical orientation is TB: each series lane is a **column**;
 * migrations stack **top-to-bottom** inside the column. The four
 * orientations (TB/BT/LR/RL) are pure axis swaps on top of canonical, so
 * paint code doesn't need special cases.
 *
 * Pure function of the view model + options. No memo, no DOM, no runes —
 * the caller wraps this in a `$derived` and the identity of the returned
 * object is the memo key for downstream reactivity.
 */

export type Orientation = "TB" | "BT" | "LR" | "RL";

export interface LaneLayoutOptions {
  orientation?: Orientation;
  /** Node width in canonical (TB) axis. Default 200. */
  nodeWidth?: number;
  /** Node height in canonical (TB) axis. Default 56. */
  nodeHeight?: number;
  /** Horizontal gap between lanes. Default 96 (48 gutter on each side, per §8 of the plan). */
  laneGap?: number;
  /** Vertical gap between migrations inside a lane. Default 24. */
  rowGap?: number;
  /** Extra vertical space above the first migration for the lane header. Default 48. */
  headerHeight?: number;
}

const DEFAULTS = {
  orientation: "TB" as Orientation,
  nodeWidth: 200,
  nodeHeight: 56,
  laneGap: 96,
  rowGap: 24,
  headerHeight: 48,
};

export interface PositionedMigrationNode {
  migrationId: string;
  seriesId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  status: MigrationExecutionStatus;
  hasConflict: boolean;
  isSelectable: boolean;
  label: string;
  version: string;
  error: string | null;
  raw: MigrationNodeVM["raw"];
}

export interface PositionedLaneHeader {
  seriesId: string;
  name: string;
  isActive: boolean;
  isReadOnly: boolean;
  status: MigrationNodeVM["status"] | SeriesLaneVM["status"];
  /** Header rect center X in oriented coords. */
  x: number;
  /** Header rect center Y in oriented coords. */
  y: number;
  w: number;
  h: number;
  /** Lane body vertical extent for the color-band paint. */
  bandX: number;
  bandY: number;
  bandW: number;
  bandH: number;
  /** Raw lane for downstream reads. */
  raw: SeriesLaneVM["raw"];
}

export interface PositionedChainEdge {
  key: string;
  fromMigrationId: string;
  toMigrationId: string;
  points: ReadonlyArray<{ x: number; y: number }>;
  childStatus: MigrationExecutionStatus;
  seriesId: string;
}

export interface PositionedForkEdge {
  key: string;
  fromSeriesId: string;
  toSeriesId: string;
  points: ReadonlyArray<{ x: number; y: number }>;
  childStatus: SeriesLaneVM["status"];
}

export interface PositionedMergeArc {
  key: string;
  fromSeriesId: string;
  toSeriesId: string;
  /** Two endpoints and a control point for a soft quadratic curve. */
  from: { x: number; y: number };
  to: { x: number; y: number };
  control: { x: number; y: number };
}

export interface PositionedConflictEdge {
  key: string;
  aMigrationId: string;
  bMigrationId: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  midpoint: { x: number; y: number };
  severity: ConflictEdgeVM["severity"];
  code: string;
  conflictType: string;
}

export interface LayoutBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PositionedTree {
  orientation: Orientation;
  laneHeaders: readonly PositionedLaneHeader[];
  migrations: readonly PositionedMigrationNode[];
  chainEdges: readonly PositionedChainEdge[];
  forkEdges: readonly PositionedForkEdge[];
  mergeArcs: readonly PositionedMergeArc[];
  conflictEdges: readonly PositionedConflictEdge[];
  bounds: LayoutBounds;
  /** Migration id → its positioned node, for hit-testing and popover anchors. */
  migrationIndex: Map<string, PositionedMigrationNode>;
  /** Series id → its lane header, for lane clicks and jump-to-lane. */
  laneIndex: Map<string, PositionedLaneHeader>;
}

/**
 * Compute canvas positions for every element in the view model.
 */
export function layoutSeriesTreeLanes(
  vm: SeriesTreeViewModel,
  options: LaneLayoutOptions = {}
): PositionedTree {
  const orientation = options.orientation ?? DEFAULTS.orientation;
  const nodeWidth = options.nodeWidth ?? DEFAULTS.nodeWidth;
  const nodeHeight = options.nodeHeight ?? DEFAULTS.nodeHeight;
  const laneGap = options.laneGap ?? DEFAULTS.laneGap;
  const rowGap = options.rowGap ?? DEFAULTS.rowGap;
  const headerHeight = options.headerHeight ?? DEFAULTS.headerHeight;

  if (vm.lanes.length === 0) {
    return {
      orientation,
      laneHeaders: [],
      migrations: [],
      chainEdges: [],
      forkEdges: [],
      mergeArcs: [],
      conflictEdges: [],
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      migrationIndex: new Map(),
      laneIndex: new Map(),
    };
  }

  const columnStride = nodeWidth + laneGap;
  const rowStride = nodeHeight + rowGap;

  // Canonical (TB) positions: each lane's column X, each migration's row Y.
  const laneColumnX = new Map<string, number>();
  const laneMaxRow = new Map<string, number>();
  for (const lane of vm.lanes) {
    laneColumnX.set(lane.seriesId, lane.laneIndex * columnStride + nodeWidth / 2);
    laneMaxRow.set(lane.seriesId, Math.max(1, lane.migrations.length));
  }

  // Canonical body Y for migrations starts below the header.
  const rowY = (laneOrder: number): number =>
    headerHeight + nodeHeight / 2 + laneOrder * rowStride;

  const migrations: PositionedMigrationNode[] = [];
  const migrationIndex = new Map<string, PositionedMigrationNode>();
  const canonicalMigration = new Map<string, { cx: number; cy: number; w: number; h: number }>();

  for (const lane of vm.lanes) {
    const cx = laneColumnX.get(lane.seriesId)!;
    for (const node of lane.migrations) {
      const cy = rowY(node.laneOrder);
      canonicalMigration.set(node.migrationId, { cx, cy, w: nodeWidth, h: nodeHeight });
      const positioned = orientPositioned(orientation, cx, cy, nodeWidth, nodeHeight, {
        migrationId: node.migrationId,
        seriesId: node.seriesId,
        status: node.status,
        hasConflict: node.hasConflict,
        isSelectable: node.isSelectable,
        label: node.label,
        version: node.version,
        error: node.error,
        raw: node.raw,
      });
      migrations.push(positioned);
      migrationIndex.set(node.migrationId, positioned);
    }
  }

  const laneHeaders: PositionedLaneHeader[] = [];
  const laneIndex = new Map<string, PositionedLaneHeader>();
  for (const lane of vm.lanes) {
    const cx = laneColumnX.get(lane.seriesId)!;
    const cy = headerHeight / 2;
    const migrationsCount = lane.migrations.length;
    const bandCyStart = headerHeight;
    const bandCyEnd = migrationsCount === 0
      ? headerHeight + nodeHeight
      : rowY(migrationsCount - 1) + nodeHeight / 2 + rowGap / 2;
    const positioned = orientLaneHeader(orientation, {
      seriesId: lane.seriesId,
      name: lane.name,
      isActive: lane.isActive,
      isReadOnly: lane.isReadOnly,
      status: lane.status,
      cx,
      cy,
      w: nodeWidth,
      h: headerHeight - 8,
      bandCx: cx,
      bandCy: (bandCyStart + bandCyEnd) / 2,
      bandW: nodeWidth + laneGap * 0.35,
      bandH: bandCyEnd - bandCyStart,
      raw: lane.raw,
    });
    laneHeaders.push(positioned);
    laneIndex.set(lane.seriesId, positioned);
  }

  const chainEdges = vm.chainEdges
    .map((edge) => positionChainEdge(edge, canonicalMigration, orientation, nodeHeight, rowGap))
    .filter(isPresent);
  const forkEdges = vm.forkEdges
    .map((edge) =>
      positionForkEdge(edge, vm, canonicalMigration, laneColumnX, orientation, nodeHeight, headerHeight, rowGap)
    )
    .filter(isPresent);
  const mergeArcs = vm.mergeArcs
    .map((arc) =>
      positionMergeArc(arc, vm, canonicalMigration, laneColumnX, orientation, nodeHeight, headerHeight, rowGap)
    )
    .filter(isPresent);
  const conflictEdges = vm.conflictEdges
    .map((edge) => positionConflictEdge(edge, canonicalMigration, orientation, nodeWidth))
    .filter(isPresent);

  const bounds = computeBounds(migrations, laneHeaders);

  return {
    orientation,
    laneHeaders,
    migrations,
    chainEdges,
    forkEdges,
    mergeArcs,
    conflictEdges,
    bounds,
    migrationIndex,
    laneIndex,
  };
}

// ── Orientation transforms ──────────────────────────────────────────────

interface OrientedMigrationCommon {
  migrationId: string;
  seriesId: string;
  status: MigrationExecutionStatus;
  hasConflict: boolean;
  isSelectable: boolean;
  label: string;
  version: string;
  error: string | null;
  raw: MigrationNodeVM["raw"];
}

function orientPositioned(
  orientation: Orientation,
  cx: number,
  cy: number,
  w: number,
  h: number,
  common: OrientedMigrationCommon
): PositionedMigrationNode {
  const { x, y, w: outW, h: outH } = swapForOrientation(orientation, cx, cy, w, h);
  return { ...common, x, y, w: outW, h: outH };
}

interface OrientedLaneInput {
  seriesId: string;
  name: string;
  isActive: boolean;
  isReadOnly: boolean;
  status: SeriesLaneVM["status"];
  cx: number;
  cy: number;
  w: number;
  h: number;
  bandCx: number;
  bandCy: number;
  bandW: number;
  bandH: number;
  raw: SeriesLaneVM["raw"];
}

function orientLaneHeader(
  orientation: Orientation,
  input: OrientedLaneInput
): PositionedLaneHeader {
  const head = swapForOrientation(orientation, input.cx, input.cy, input.w, input.h);
  const band = swapForOrientation(orientation, input.bandCx, input.bandCy, input.bandW, input.bandH);
  return {
    seriesId: input.seriesId,
    name: input.name,
    isActive: input.isActive,
    isReadOnly: input.isReadOnly,
    status: input.status,
    x: head.x,
    y: head.y,
    w: head.w,
    h: head.h,
    bandX: band.x,
    bandY: band.y,
    bandW: band.w,
    bandH: band.h,
    raw: input.raw,
  };
}

function swapForOrientation(
  orientation: Orientation,
  cx: number,
  cy: number,
  w: number,
  h: number
): { x: number; y: number; w: number; h: number } {
  switch (orientation) {
    case "TB":
      return { x: cx, y: cy, w, h };
    case "BT":
      return { x: cx, y: -cy, w, h };
    case "LR":
      return { x: cy, y: cx, w: h, h: w };
    case "RL":
      return { x: -cy, y: cx, w: h, h: w };
  }
}

function orientPoint(orientation: Orientation, cx: number, cy: number): { x: number; y: number } {
  switch (orientation) {
    case "TB":
      return { x: cx, y: cy };
    case "BT":
      return { x: cx, y: -cy };
    case "LR":
      return { x: cy, y: cx };
    case "RL":
      return { x: -cy, y: cx };
  }
}

// ── Edges: chain, fork, merge, conflict ────────────────────────────────

interface CanonicalMigrationPos {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

function positionChainEdge(
  edge: ChainEdge,
  canonicalMigration: Map<string, CanonicalMigrationPos>,
  orientation: Orientation,
  nodeHeight: number,
  rowGap: number
): PositionedChainEdge | null {
  const from = canonicalMigration.get(edge.fromMigrationId);
  const to = canonicalMigration.get(edge.toMigrationId);
  if (!from || !to) return null;
  const fromEdgeY = from.cy + nodeHeight / 2;
  const toEdgeY = to.cy - nodeHeight / 2;
  const midY = (fromEdgeY + toEdgeY) / 2;
  const cx = (from.cx + to.cx) / 2;
  const pts = [
    orientPoint(orientation, from.cx, fromEdgeY),
    orientPoint(orientation, from.cx, midY),
    orientPoint(orientation, cx, midY),
    orientPoint(orientation, to.cx, midY),
    orientPoint(orientation, to.cx, toEdgeY),
  ];
  return {
    key: `chain::${edge.seriesId}::${edge.fromMigrationId}->${edge.toMigrationId}`,
    fromMigrationId: edge.fromMigrationId,
    toMigrationId: edge.toMigrationId,
    childStatus: edge.childStatus,
    seriesId: edge.seriesId,
    points: pts,
  };
}

function positionForkEdge(
  edge: ForkEdge,
  vm: SeriesTreeViewModel,
  canonicalMigration: Map<string, CanonicalMigrationPos>,
  laneColumnX: Map<string, number>,
  orientation: Orientation,
  nodeHeight: number,
  headerHeight: number,
  rowGap: number
): PositionedForkEdge | null {
  const from = canonicalMigration.get(edge.fromMigrationId);
  if (!from) return null;
  const toLaneX = laneColumnX.get(edge.toSeriesId);
  if (toLaneX == null) return null;

  const to = edge.toMigrationId ? canonicalMigration.get(edge.toMigrationId) : null;
  const toCx = to?.cx ?? toLaneX;
  const toCy = to?.cy ?? headerHeight + nodeHeight / 2;
  const toEdgeY = to ? toCy - nodeHeight / 2 : headerHeight;

  // Route from the right (parent) edge of `from` to the entry edge of the
  // child lane: down half a row, across to the child column, then down
  // into the child's top.
  const fromEdgeXRight = from.cx + laneWidthGuess(edge, vm, canonicalMigration) / 2;
  const fromEdgeY = from.cy;
  const midY = (fromEdgeY + toEdgeY) / 2 + rowGap / 2;

  const pts = [
    orientPoint(orientation, fromEdgeXRight, fromEdgeY),
    orientPoint(orientation, fromEdgeXRight + 12, fromEdgeY),
    orientPoint(orientation, fromEdgeXRight + 12, midY),
    orientPoint(orientation, toCx, midY),
    orientPoint(orientation, toCx, toEdgeY),
  ];

  return {
    key: `fork::${edge.fromSeriesId}->${edge.toSeriesId}`,
    fromSeriesId: edge.fromSeriesId,
    toSeriesId: edge.toSeriesId,
    childStatus: edge.childSeriesStatus,
    points: pts,
  };
}

function laneWidthGuess(
  _edge: ForkEdge,
  _vm: SeriesTreeViewModel,
  _canonicalMigration: Map<string, CanonicalMigrationPos>
): number {
  // Approximates the parent-side migration's node width. Keeps the fork
  // edge anchored at the right edge of the parent regardless of the
  // parent lane's own width (all lanes share `nodeWidth` today).
  return DEFAULTS.nodeWidth;
}

function positionMergeArc(
  arc: MergeArc,
  vm: SeriesTreeViewModel,
  canonicalMigration: Map<string, CanonicalMigrationPos>,
  laneColumnX: Map<string, number>,
  orientation: Orientation,
  nodeHeight: number,
  headerHeight: number,
  rowGap: number
): PositionedMergeArc | null {
  const fromCx =
    (arc.fromMigrationId != null ? canonicalMigration.get(arc.fromMigrationId)?.cx : undefined) ??
    laneColumnX.get(arc.fromSeriesId);
  const fromCy =
    arc.fromMigrationId != null
      ? canonicalMigration.get(arc.fromMigrationId)?.cy
      : headerHeight + nodeHeight / 2;
  const toCx =
    (arc.toMigrationId != null ? canonicalMigration.get(arc.toMigrationId)?.cx : undefined) ??
    laneColumnX.get(arc.toSeriesId);
  const toCy =
    arc.toMigrationId != null
      ? canonicalMigration.get(arc.toMigrationId)?.cy
      : headerHeight + nodeHeight / 2;
  if (fromCx == null || fromCy == null || toCx == null || toCy == null) return null;

  const midX = (fromCx + toCx) / 2;
  const midY = (fromCy + toCy) / 2;
  // Push the control point off the midline so the arc reads as an arc,
  // not a line — one row's worth toward the "outside" of the sweep.
  const controlY = midY + nodeHeight;
  return {
    key: `merge::${arc.fromSeriesId}->${arc.toSeriesId}`,
    fromSeriesId: arc.fromSeriesId,
    toSeriesId: arc.toSeriesId,
    from: orientPoint(orientation, fromCx, fromCy),
    to: orientPoint(orientation, toCx, toCy),
    control: orientPoint(orientation, midX, controlY),
  };
}

function positionConflictEdge(
  edge: ConflictEdgeVM,
  canonicalMigration: Map<string, CanonicalMigrationPos>,
  orientation: Orientation,
  nodeWidth: number
): PositionedConflictEdge | null {
  const a = canonicalMigration.get(edge.aMigrationId);
  const b = canonicalMigration.get(edge.bMigrationId);
  if (!a || !b) return null;
  // Anchor on the nearest horizontal edge of each node so the segment
  // stays short and doesn't cut through the node body.
  const aAnchorX = a.cx < b.cx ? a.cx + nodeWidth / 2 : a.cx - nodeWidth / 2;
  const bAnchorX = a.cx < b.cx ? b.cx - nodeWidth / 2 : b.cx + nodeWidth / 2;
  const midX = (aAnchorX + bAnchorX) / 2;
  const midY = (a.cy + b.cy) / 2;
  return {
    key: `conflict::${edge.id}`,
    aMigrationId: edge.aMigrationId,
    bMigrationId: edge.bMigrationId,
    from: orientPoint(orientation, aAnchorX, a.cy),
    to: orientPoint(orientation, bAnchorX, b.cy),
    midpoint: orientPoint(orientation, midX, midY),
    severity: edge.severity,
    code: edge.code,
    conflictType: edge.conflictType,
  };
}

// ── Bounds ──────────────────────────────────────────────────────────────

function computeBounds(
  migrations: readonly PositionedMigrationNode[],
  laneHeaders: readonly PositionedLaneHeader[]
): LayoutBounds {
  if (migrations.length === 0 && laneHeaders.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of migrations) {
    minX = Math.min(minX, node.x - node.w / 2);
    minY = Math.min(minY, node.y - node.h / 2);
    maxX = Math.max(maxX, node.x + node.w / 2);
    maxY = Math.max(maxY, node.y + node.h / 2);
  }
  for (const header of laneHeaders) {
    minX = Math.min(minX, header.x - header.w / 2, header.bandX - header.bandW / 2);
    minY = Math.min(minY, header.y - header.h / 2, header.bandY - header.bandH / 2);
    maxX = Math.max(maxX, header.x + header.w / 2, header.bandX + header.bandW / 2);
    maxY = Math.max(maxY, header.y + header.h / 2, header.bandY + header.bandH / 2);
  }
  return { minX, minY, maxX, maxY };
}

function isPresent<T>(v: T | null): v is T {
  return v !== null;
}
