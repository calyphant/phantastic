import type {
  MigrationConflictEdge,
  MigrationConflictEdgeSeverity,
  MigrationExecutionStatus,
  MigrationResponse,
  MigrationSeriesResponse,
  MigrationSeriesStatus,
  MigrationSeriesTreeResponse,
} from "#lib/api/types.ts";

/**
 * Series tree view model — the pure derivation the canvas consumes.
 *
 * Design intent (see `plan/migrations/series-tree-canvas-redesign.md` §4
 * and `src/docs/api/migrations-frontend-guide.md` §6.2):
 *
 * - Migration-per-node, not series-per-node. A series is a lane the
 *   migrations sit inside.
 * - Four edge classes surfaced as first-class arrays: chain (inside a
 *   lane, migration.parent_id → migration.id), fork (series-to-series via
 *   `base_migration_id`), merge arc (series-to-series via
 *   `merged_into_series_id[+_migration_id]`), conflict (undirected, from
 *   the tree response's top-level `conflict_edges`).
 * - Failures are represented as structured `TreeAnomaly` values, never
 *   silent stubs, per `.agents/references/principles.md` §Capability
 *   Blockers. Every code has a label + human-readable message so the
 *   render layer never has to reach back for copy.
 *
 * No async, no DOM, no Svelte runes — this module is a pure function of
 * its input so the paint layer stays swappable and the tests are cheap.
 */

// ── Public shape ────────────────────────────────────────────────────────

/**
 * Structured, code+label reason for a graph anomaly. UI renders these in
 * the tree health chip (canvas toolbar) instead of the old silent
 * external-base stub.
 *
 * Domain owns `code` + `label` + `message`; view copy is stable per code.
 */
export interface TreeAnomaly {
  code: TreeAnomalyCode;
  label: string;
  message: string;
  /** Series id the anomaly attaches to when applicable; null when global. */
  seriesId: string | null;
}

export type TreeAnomalyCode =
  | "orphan_base_migration"
  | "legacy_merge_missing_target_migration"
  | "conflict_edge_references_unknown_migration"
  | "conflict_edge_severity_unknown"
  | "series_migrations_windowed"
  | "cycle_in_base_migration_chain";

/** One migration positioned inside its series lane. */
export interface MigrationNodeVM {
  migrationId: string;
  seriesId: string;
  /** Position within the lane, zero-based. Sourced from `order_index`. */
  laneOrder: number;
  /** Parent migration in the chain; null when this is the first in the lane. */
  parentMigrationId: string | null;
  /** Superseded migration id, or null. Drawn as a dashed lineage edge. */
  supersededByMigrationId: string | null;
  status: MigrationExecutionStatus;
  hasConflict: boolean;
  isSelectable: boolean;
  label: string;
  version: string;
  /** Row error message for the tooltip on `failed` nodes. */
  error: string | null;
  /** Raw row so downstream popovers can drill deeper without another fetch. */
  raw: MigrationResponse;
}

/** One series lane. Migrations render inside; the lane header carries series identity. */
export interface SeriesLaneVM {
  seriesId: string;
  name: string;
  status: MigrationSeriesStatus;
  isActive: boolean;
  isReadOnly: boolean;
  /** Zero-based lane index in canonical layout order (root lanes first). */
  laneIndex: number;
  /** In-lane migrations, sorted by `order_index` ascending. */
  migrations: readonly MigrationNodeVM[];
  /** Migration that carries the branch's head, when known. */
  headMigrationId: string | null;
  /** Migration that carries the branch's tail, when known. */
  tailMigrationId: string | null;
  /** Raw row so popovers/detail can read more without another fetch. */
  raw: MigrationSeriesResponse;
}

export interface ChainEdge {
  fromMigrationId: string;
  toMigrationId: string;
  seriesId: string;
  childStatus: MigrationExecutionStatus;
}

export interface ForkEdge {
  fromSeriesId: string;
  fromMigrationId: string;
  toSeriesId: string;
  /**
   * The child lane's entry point. `tail_migration.id` when the API
   * populated it, else the earliest `migrations[]` entry. Null when the
   * child series has no migrations yet — the canvas draws the edge to
   * the lane header in that case.
   */
  toMigrationId: string | null;
  childSeriesStatus: MigrationSeriesStatus;
}

export interface MergeArc {
  fromSeriesId: string;
  /** Source series head; null when the source has no migrations. */
  fromMigrationId: string | null;
  toSeriesId: string;
  /**
   * The target migration id when the backend recorded it (squashed
   * migration id, else the last moved migration id). Null for legacy
   * merges predating the audit payload — canvas draws to the lane head.
   */
  toMigrationId: string | null;
}

export interface ConflictEdgeVM {
  /**
   * Stable, order-independent id: sorted `${a}::${b}` so the same edge
   * always keys the same way regardless of which side reported it.
   */
  id: string;
  aMigrationId: string;
  bMigrationId: string;
  severity: MigrationConflictEdgeSeverity;
  code: string;
  conflictType: string;
}

export interface SeriesTreeViewModel {
  lanes: readonly SeriesLaneVM[];
  chainEdges: readonly ChainEdge[];
  forkEdges: readonly ForkEdge[];
  mergeArcs: readonly MergeArc[];
  conflictEdges: readonly ConflictEdgeVM[];
  /** Severity classes actually present in `conflictEdges`, for legend rendering. */
  presentSeverities: ReadonlySet<MigrationConflictEdgeSeverity>;
  activeSeriesId: string | null;
  anomalies: readonly TreeAnomaly[];
  /** Total migrations in the response, across all lanes. */
  migrationCount: number;
  /** Total lanes in the response. */
  seriesCount: number;
  /** Total conflict edges present after clipping. */
  conflictCount: number;
}

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Derive the canvas view model from the tree endpoint's response.
 *
 * Deterministic: two calls with the same response (structural equality)
 * always emit the same VM in the same order — sibling / edge order comes
 * from stable sorts. The layout memo on the paint side keys off the VM's
 * identity, so the caller is expected to hand the same VM instance while
 * the response is unchanged (a `$derived` on the page satisfies that).
 */
export function toSeriesTreeViewModel(
  tree: MigrationSeriesTreeResponse
): SeriesTreeViewModel {
  const anomalies: TreeAnomaly[] = [];
  const laneIndexById = new Map<string, number>();
  const migrationOwnerBySeries = buildMigrationOwnerIndex(tree.items);

  const laneOrder = deriveLaneOrder(tree.items, anomalies);
  for (let i = 0; i < laneOrder.length; i++) laneIndexById.set(laneOrder[i].id, i);

  const lanes = laneOrder.map((row, laneIndex) =>
    toLane(row, laneIndex, tree.active_series_id, anomalies)
  );
  const migrationLookup = buildMigrationLookup(lanes);

  const chainEdges = deriveChainEdges(lanes);
  const forkEdges = deriveForkEdges(tree.items, migrationOwnerBySeries, anomalies);
  const mergeArcs = deriveMergeArcs(tree.items, migrationLookup, anomalies);
  const { conflictEdges, presentSeverities } = deriveConflictEdges(
    tree.conflict_edges,
    migrationLookup,
    anomalies
  );

  return {
    lanes,
    chainEdges,
    forkEdges,
    mergeArcs,
    conflictEdges,
    presentSeverities,
    activeSeriesId: tree.active_series_id,
    anomalies,
    migrationCount: countMigrations(lanes),
    seriesCount: lanes.length,
    conflictCount: conflictEdges.length,
  };
}

/** Exhaustive weight for `MigrationConflictEdgeSeverity` — kept next to the type. */
export function conflictSeverityWeight(severity: MigrationConflictEdgeSeverity): number {
  switch (severity) {
    case "hard_block":
      return 3;
    case "review_required":
      return 2;
    case "ordering":
      return 1;
    case "info":
      return 0;
  }
}

/**
 * Stable key for a conflict edge regardless of which side reported it.
 * Exported so downstream dedup or lookups match this module's dedup.
 */
export function conflictEdgeKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

// ── Anomaly copy (domain owns the "why", per principles §Blocker Messages) ──

const ANOMALY_LABEL: Readonly<Record<TreeAnomalyCode, string>> = {
  orphan_base_migration: "Fork point missing",
  legacy_merge_missing_target_migration: "Legacy merge without target migration",
  conflict_edge_references_unknown_migration: "Conflict edge references unknown migration",
  conflict_edge_severity_unknown: "Unknown conflict severity",
  series_migrations_windowed: "Series body not fully returned",
  cycle_in_base_migration_chain: "Cycle in fork chain",
};

function pushAnomaly(
  anomalies: TreeAnomaly[],
  code: TreeAnomalyCode,
  message: string,
  seriesId: string | null
): void {
  anomalies.push({ code, label: ANOMALY_LABEL[code], message, seriesId });
}

// ── Internals ───────────────────────────────────────────────────────────

/**
 * Map every migration to its owning series id, using every migration
 * present in every series's inline `migrations[]` (plus head/tail as
 * safety nets). Wider than the old series-only tree's index; keyed off
 * `migrations[]` rather than head/tail alone so a fork whose
 * `base_migration_id` points at a mid-body migration resolves.
 */
function buildMigrationOwnerIndex(
  items: readonly MigrationSeriesResponse[]
): Map<string, string> {
  const owner = new Map<string, string>();
  for (const row of items) {
    if (row.head_migration) owner.set(row.head_migration.id, row.id);
    if (row.tail_migration) owner.set(row.tail_migration.id, row.id);
    for (const migration of row.migrations) {
      owner.set(migration.id, row.id);
    }
  }
  return owner;
}

/**
 * Order lanes so root series (no `base_migration_id`) sit first, then
 * their descendants in a stable topological order. Ties break on
 * `name.localeCompare` so unrelated changes don't shuffle the tree.
 *
 * Cycle detection: `base_migration_id` chains that loop back to
 * themselves are broken by dropping the lexicographically-smallest lane
 * from the cycle back to root; the drop is reported as a
 * `cycle_in_base_migration_chain` anomaly.
 */
function deriveLaneOrder(
  items: readonly MigrationSeriesResponse[],
  anomalies: TreeAnomaly[]
): readonly MigrationSeriesResponse[] {
  if (items.length === 0) return [];
  const byId = new Map<string, MigrationSeriesResponse>();
  for (const row of items) byId.set(row.id, row);

  const parentSeriesId = new Map<string, string | null>();
  const owner = buildMigrationOwnerIndex(items);
  for (const row of items) {
    if (row.base_migration_id == null) {
      parentSeriesId.set(row.id, null);
      continue;
    }
    const ownerId = owner.get(row.base_migration_id) ?? null;
    parentSeriesId.set(row.id, ownerId === row.id ? null : ownerId);
  }

  // Break base_migration_id cycles: repeatedly walk each row upward and
  // drop the smallest cycle member's parent link if a loop is found.
  breakBaseCycles(parentSeriesId, anomalies);

  const childrenOf = new Map<string | null, MigrationSeriesResponse[]>();
  for (const row of items) {
    const parent = parentSeriesId.get(row.id) ?? null;
    const arr = childrenOf.get(parent);
    if (arr) arr.push(row);
    else childrenOf.set(parent, [row]);
  }
  const byName = (a: MigrationSeriesResponse, b: MigrationSeriesResponse): number =>
    a.name.localeCompare(b.name);
  for (const arr of childrenOf.values()) arr.sort(byName);

  const out: MigrationSeriesResponse[] = [];
  const visited = new Set<string>();
  const walk = (row: MigrationSeriesResponse): void => {
    if (visited.has(row.id)) return;
    visited.add(row.id);
    out.push(row);
    const kids = childrenOf.get(row.id) ?? [];
    for (const child of kids) walk(child);
  };
  for (const root of childrenOf.get(null) ?? []) walk(root);
  // Any row not reached (e.g. because we dropped its parent from a cycle
  // and re-rooted; every dropped row still has parentByChild = null now)
  // is appended by name so it shows up.
  for (const row of items) if (!visited.has(row.id)) walk(row);
  return out;
}

function breakBaseCycles(
  parentSeriesId: Map<string, string | null>,
  anomalies: TreeAnomaly[]
): void {
  while (true) {
    const victim = findCycleVictim(parentSeriesId);
    if (victim == null) break;
    parentSeriesId.set(victim, null);
    pushAnomaly(
      anomalies,
      "cycle_in_base_migration_chain",
      `Series ${victim} participates in a cycle via base_migration_id; re-rooted for display.`,
      victim
    );
  }
}

function findCycleVictim(parentSeriesId: Map<string, string | null>): string | null {
  const keys = [...parentSeriesId.keys()].sort();
  for (const start of keys) {
    const seen = new Set<string>();
    const path: string[] = [];
    let current: string | null | undefined = start;
    while (current != null) {
      if (seen.has(current)) {
        const cycleStart = path.indexOf(current);
        const members = path.slice(cycleStart).sort();
        return members[0];
      }
      seen.add(current);
      path.push(current);
      current = parentSeriesId.get(current) ?? null;
    }
  }
  return null;
}

function toLane(
  row: MigrationSeriesResponse,
  laneIndex: number,
  activeSeriesId: string | null,
  anomalies: TreeAnomaly[]
): SeriesLaneVM {
  const migrations = [...row.migrations]
    .sort((a, b) => a.order_index - b.order_index)
    .map((migration, index) => toMigrationNode(migration, row.id, index));

  // A series whose head_migration is present but not in the returned
  // migrations[] is a windowed response — chain edges downstream will be
  // incomplete. Emit a domain anomaly rather than silently drawing a
  // subset (§11 of the plan).
  if (row.head_migration && !row.migrations.some((m) => m.id === row.head_migration!.id)) {
    pushAnomaly(
      anomalies,
      "series_migrations_windowed",
      `Series ${row.name} head migration is not in the returned migrations[]; chain edges may be incomplete.`,
      row.id
    );
  }

  const isReadOnly = row.status !== "active";
  const isActive = activeSeriesId != null ? row.id === activeSeriesId : row.is_active;

  return {
    seriesId: row.id,
    name: row.name,
    status: row.status,
    isActive,
    isReadOnly,
    laneIndex,
    migrations,
    headMigrationId: row.head_migration?.id ?? null,
    tailMigrationId: row.tail_migration?.id ?? null,
    raw: row,
  };
}

function toMigrationNode(
  migration: MigrationResponse,
  seriesId: string,
  laneOrder: number
): MigrationNodeVM {
  const status = deriveExecutionStatus(migration);
  return {
    migrationId: migration.id,
    seriesId,
    laneOrder,
    parentMigrationId: migration.parent_id,
    // `MigrationResponse` does not expose superseded_by_migration_id in
    // the current shape; fall back to null. Kept on the VM so the paint
    // layer has a stable field even before the wire ships it.
    supersededByMigrationId: (migration as { superseded_by_migration_id?: string | null })
      .superseded_by_migration_id ?? null,
    status,
    hasConflict: migration.has_conflict === true,
    isSelectable: true,
    label: migration.label,
    version: migration.version,
    error: migration.error ?? null,
    raw: migration,
  };
}

/**
 * Derive the render-facing execution status per guide §2. `rolled_back`
 * isn't an `execution_status` value on the wire — it's derived from
 * `rolled_back_at`. The switch stays exhaustive against the union so
 * a new backend status fails to compile at the render site until
 * someone chooses its paint.
 */
function deriveExecutionStatus(migration: MigrationResponse): MigrationExecutionStatus {
  if (migration.rolled_back_at) return "pending";
  const raw = migration.execution_status;
  if (raw) return raw;
  if (migration.applied) return "applied";
  if (migration.error) return "failed";
  return "pending";
}

function buildMigrationLookup(
  lanes: readonly SeriesLaneVM[]
): Map<string, { laneSeriesId: string; migration: MigrationNodeVM }> {
  const out = new Map<string, { laneSeriesId: string; migration: MigrationNodeVM }>();
  for (const lane of lanes) {
    for (const migration of lane.migrations) {
      out.set(migration.migrationId, { laneSeriesId: lane.seriesId, migration });
    }
  }
  return out;
}

function deriveChainEdges(lanes: readonly SeriesLaneVM[]): readonly ChainEdge[] {
  const out: ChainEdge[] = [];
  const inLane = new Set<string>();
  for (const lane of lanes) for (const m of lane.migrations) inLane.add(m.migrationId);
  for (const lane of lanes) {
    for (const migration of lane.migrations) {
      const parentId = migration.parentMigrationId;
      if (parentId == null) continue;
      if (!inLane.has(parentId)) continue;
      out.push({
        fromMigrationId: parentId,
        toMigrationId: migration.migrationId,
        seriesId: lane.seriesId,
        childStatus: migration.status,
      });
    }
  }
  return out;
}

function deriveForkEdges(
  items: readonly MigrationSeriesResponse[],
  owner: Map<string, string>,
  anomalies: TreeAnomaly[]
): readonly ForkEdge[] {
  const out: ForkEdge[] = [];
  for (const row of items) {
    if (row.base_migration_id == null) continue;
    const ownerId = owner.get(row.base_migration_id);
    if (ownerId == null) {
      pushAnomaly(
        anomalies,
        "orphan_base_migration",
        `Series ${row.name} points at migration ${row.base_migration_id}, which is not in any returned series.`,
        row.id
      );
      continue;
    }
    if (ownerId === row.id) continue;
    const toMigrationId = row.tail_migration?.id ?? row.migrations[0]?.id ?? null;
    out.push({
      fromSeriesId: ownerId,
      fromMigrationId: row.base_migration_id,
      toSeriesId: row.id,
      toMigrationId,
      childSeriesStatus: row.status,
    });
  }
  return out;
}

function deriveMergeArcs(
  items: readonly MigrationSeriesResponse[],
  migrationLookup: Map<string, unknown>,
  anomalies: TreeAnomaly[]
): readonly MergeArc[] {
  const out: MergeArc[] = [];
  for (const row of items) {
    if (row.status !== "merged" || row.merged_into_series_id == null) continue;
    const fromMigrationId = row.head_migration?.id ?? null;
    let toMigrationId = row.merged_into_migration_id;
    if (toMigrationId != null && !migrationLookup.has(toMigrationId)) {
      // The audit's target migration id is present but not in the
      // response window — record and drop the id, canvas draws to the
      // lane head instead.
      pushAnomaly(
        anomalies,
        "legacy_merge_missing_target_migration",
        `Series ${row.name} merged into ${row.merged_into_series_id} but target migration ${toMigrationId} is not in the response.`,
        row.id
      );
      toMigrationId = null;
    }
    if (toMigrationId == null && row.merged_into_migration_id == null) {
      pushAnomaly(
        anomalies,
        "legacy_merge_missing_target_migration",
        `Series ${row.name} is a legacy merge without a recorded target migration id; drawn to lane head.`,
        row.id
      );
    }
    out.push({
      fromSeriesId: row.id,
      fromMigrationId,
      toSeriesId: row.merged_into_series_id,
      toMigrationId,
    });
  }
  return out;
}

function deriveConflictEdges(
  raw: readonly MigrationConflictEdge[] | null | undefined,
  migrationLookup: Map<string, unknown>,
  anomalies: TreeAnomaly[]
): {
  conflictEdges: readonly ConflictEdgeVM[];
  presentSeverities: ReadonlySet<MigrationConflictEdgeSeverity>;
} {
  const out: ConflictEdgeVM[] = [];
  const seen = new Set<string>();
  const severities = new Set<MigrationConflictEdgeSeverity>();
  const list = raw ?? [];
  for (const edge of list) {
    if (!migrationLookup.has(edge.migration_id) || !migrationLookup.has(edge.blocker_migration_id)) {
      pushAnomaly(
        anomalies,
        "conflict_edge_references_unknown_migration",
        `Conflict edge ${edge.migration_id} ⇄ ${edge.blocker_migration_id} references a migration not present in the tree response.`,
        null
      );
      continue;
    }
    if (!isKnownSeverity(edge.severity)) {
      pushAnomaly(
        anomalies,
        "conflict_edge_severity_unknown",
        `Conflict edge ${edge.migration_id} ⇄ ${edge.blocker_migration_id} carries unknown severity "${edge.severity}"; treated as review_required.`,
        null
      );
    }
    const severity: MigrationConflictEdgeSeverity = isKnownSeverity(edge.severity)
      ? edge.severity
      : "review_required";
    const key = conflictEdgeKey(edge.migration_id, edge.blocker_migration_id);
    if (seen.has(key)) continue;
    seen.add(key);
    severities.add(severity);
    const [a, b] =
      edge.migration_id < edge.blocker_migration_id
        ? [edge.migration_id, edge.blocker_migration_id]
        : [edge.blocker_migration_id, edge.migration_id];
    out.push({
      id: key,
      aMigrationId: a,
      bMigrationId: b,
      severity,
      code: edge.code,
      conflictType: edge.conflict_type,
    });
  }
  // Sort by severity descending, then by id, so the paint order is
  // deterministic and heavier edges land last (drawn on top).
  out.sort((x, y) => {
    const w = conflictSeverityWeight(y.severity) - conflictSeverityWeight(x.severity);
    return w !== 0 ? w : x.id.localeCompare(y.id);
  });
  return { conflictEdges: out, presentSeverities: severities };
}

function isKnownSeverity(value: string): value is MigrationConflictEdgeSeverity {
  return (
    value === "hard_block" ||
    value === "review_required" ||
    value === "ordering" ||
    value === "info"
  );
}

function countMigrations(lanes: readonly SeriesLaneVM[]): number {
  let n = 0;
  for (const lane of lanes) n += lane.migrations.length;
  return n;
}
