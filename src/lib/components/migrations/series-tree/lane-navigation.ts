import type { PositionedTree, PositionedMigrationNode, Orientation } from "./lane-layout";

/**
 * Keyboard nav helpers over the positioned tree. Migration-per-node model,
 * so arrows walk migrations along the chain (up/down within a lane) and
 * lanes across (left/right across series columns). `[` / `]` step through
 * lanes; `{` / `}` step to first/last migration in the current lane.
 *
 * Every function is pure and orientation-aware; callers hand the current
 * `PositionedTree`, current `migrationId`, and semantic direction, and get
 * back the id to focus next (or null).
 */

export type NavDirection = "prev-in-lane" | "next-in-lane" | "prev-lane" | "next-lane";

export function resolveArrowKey(key: string, orientation: Orientation): NavDirection | null {
  switch (orientation) {
    case "TB":
      if (key === "ArrowUp") return "prev-in-lane";
      if (key === "ArrowDown") return "next-in-lane";
      if (key === "ArrowLeft") return "prev-lane";
      if (key === "ArrowRight") return "next-lane";
      return null;
    case "BT":
      if (key === "ArrowUp") return "next-in-lane";
      if (key === "ArrowDown") return "prev-in-lane";
      if (key === "ArrowLeft") return "prev-lane";
      if (key === "ArrowRight") return "next-lane";
      return null;
    case "LR":
      if (key === "ArrowLeft") return "prev-in-lane";
      if (key === "ArrowRight") return "next-in-lane";
      if (key === "ArrowUp") return "prev-lane";
      if (key === "ArrowDown") return "next-lane";
      return null;
    case "RL":
      if (key === "ArrowLeft") return "next-in-lane";
      if (key === "ArrowRight") return "prev-in-lane";
      if (key === "ArrowUp") return "prev-lane";
      if (key === "ArrowDown") return "next-lane";
      return null;
  }
}

export interface LaneIndex {
  /** Series id → ordered list of migration ids inside that lane. */
  laneMigrations: Map<string, PositionedMigrationNode[]>;
  /** Ordered series ids (left-to-right in TB). */
  seriesOrder: string[];
  /** Migration id → (seriesId, indexInLane). */
  positionOf: Map<string, { seriesId: string; indexInLane: number }>;
}

export function indexLanes(tree: PositionedTree): LaneIndex {
  const laneMigrations = new Map<string, PositionedMigrationNode[]>();
  const seriesOrder: string[] = [];
  for (const header of tree.laneHeaders) {
    laneMigrations.set(header.seriesId, []);
    seriesOrder.push(header.seriesId);
  }
  for (const node of tree.migrations) {
    const arr = laneMigrations.get(node.seriesId);
    if (arr) arr.push(node);
  }
  // Migrations are pre-sorted by laneOrder in the view model; enforce
  // here too so callers of `indexLanes` never need to know the invariant.
  for (const arr of laneMigrations.values()) {
    arr.sort((a, b) => canonicalDepth(a) - canonicalDepth(b));
  }
  const positionOf = new Map<string, { seriesId: string; indexInLane: number }>();
  for (const [seriesId, arr] of laneMigrations) {
    for (let i = 0; i < arr.length; i++) {
      positionOf.set(arr[i].migrationId, { seriesId, indexInLane: i });
    }
  }
  return { laneMigrations, seriesOrder, positionOf };
}

/**
 * Orientation-independent "how deep is this migration in its lane" score.
 * Uses positioned canvas coords rather than raw laneOrder so the sort is
 * always visually consistent regardless of the axis swap.
 */
function canonicalDepth(node: PositionedMigrationNode): number {
  // TB: y grows with depth. LR: x grows with depth. Sum works because
  // one axis is always zero-varying across migrations of the same lane.
  return node.x + node.y;
}

export function stepFrom(
  fromMigrationId: string,
  direction: NavDirection,
  index: LaneIndex
): string | null {
  const from = index.positionOf.get(fromMigrationId);
  if (!from) return null;
  const lane = index.laneMigrations.get(from.seriesId) ?? [];

  if (direction === "prev-in-lane") {
    if (from.indexInLane <= 0) return null;
    return lane[from.indexInLane - 1].migrationId;
  }
  if (direction === "next-in-lane") {
    if (from.indexInLane >= lane.length - 1) return null;
    return lane[from.indexInLane + 1].migrationId;
  }

  const laneIdx = index.seriesOrder.indexOf(from.seriesId);
  if (laneIdx === -1) return null;
  const nextIdx = direction === "prev-lane" ? laneIdx - 1 : laneIdx + 1;
  if (nextIdx < 0 || nextIdx >= index.seriesOrder.length) return null;
  const nextLane = index.laneMigrations.get(index.seriesOrder[nextIdx]) ?? [];
  if (nextLane.length === 0) return null;
  // Prefer landing at the same depth so lane-across nav feels planar.
  const target = Math.min(from.indexInLane, nextLane.length - 1);
  return nextLane[target].migrationId;
}

export function firstFocusable(index: LaneIndex): string | null {
  for (const seriesId of index.seriesOrder) {
    const lane = index.laneMigrations.get(seriesId);
    if (lane && lane.length > 0) return lane[0].migrationId;
  }
  return null;
}

export function firstInLane(seriesId: string, index: LaneIndex): string | null {
  const lane = index.laneMigrations.get(seriesId);
  return lane && lane.length > 0 ? lane[0].migrationId : null;
}

export function lastInLane(seriesId: string, index: LaneIndex): string | null {
  const lane = index.laneMigrations.get(seriesId);
  return lane && lane.length > 0 ? lane[lane.length - 1].migrationId : null;
}
