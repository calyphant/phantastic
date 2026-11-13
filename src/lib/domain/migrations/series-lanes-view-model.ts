import type {
  MigrationConflictEdgeSeverity,
  MigrationExecutionStatus,
  MigrationResponse,
  MigrationSeriesResponse,
  MigrationSeriesTreeResponse,
} from "#lib/api/types.ts";
import {
  conflictEdgeKey,
  conflictSeverityWeight,
} from "#lib/domain/migrations/series-tree-view-model.ts";

/**
 * Multi-lane timeline view model — the pure derivation the rebuilt series
 * page consumes.
 *
 * Unlike `series-tree-view-model.ts` (which positions every node on a
 * pan/zoom canvas), this model does no geometry. Each visible series is one
 * vertical lane; migrations inside a lane render top-to-bottom in
 * `order_index` order with an implicit spine (`parent_id → self` needs no
 * layout engine). Inter-lane relationships are markers, not graph edges:
 *
 * - Fork marker  — `base_migration_id` → child tail / `migrations[0]`
 * - Merge marker — head → `merged_into_series_id` / `merged_into_migration_id`
 * - Conflict marker — `conflict_edges[]` pair, rendered as a badge on both
 *   cards; clicking opens the compare drawer.
 *
 * Pure function of the tree response: no async, no DOM, no Svelte runes.
 */

export interface LaneMigrationVM {
  id: string;
  version: string;
  label: string;
  orderIndex: number;
  parentId: string | null;
  status: MigrationExecutionStatus;
  hasConflict: boolean;
  error: string | null;
  raw: MigrationResponse;
}

export interface ForkSourceRef {
  seriesId: string;
  seriesName: string;
  migrationId: string;
  migrationVersion: string;
}

export interface LaneVM {
  seriesId: string;
  name: string;
  status: MigrationSeriesResponse["status"];
  isActive: boolean;
  isReadOnly: boolean;
  /** True when this lane has no `base_migration_id` — a pinned baseline root. */
  isRoot: boolean;
  baseMigrationId: string | null;
  /**
   * Resolved fork source. Null when `isRoot`, or when the base migration is
   * not owned by another series (orphan — see `orphanFork`).
   */
  forkSource: ForkSourceRef | null;
  /** True when `base_migration_id` points outside every returned series. */
  orphanFork: boolean;
  headMigrationId: string | null;
  tailMigrationId: string | null;
  /** Entry point a fork marker draws to: tail, else first migration, else null (empty lane). */
  entryMigrationId: string | null;
  migrations: readonly LaneMigrationVM[];
  raw: MigrationSeriesResponse;
}

export interface ForkMarker {
  toSeriesId: string;
  toMigrationId: string | null;
  fromSeriesId: string | null;
  fromSeriesName: string | null;
  fromMigrationId: string | null;
  fromMigrationVersion: string | null;
  orphan: boolean;
}

export interface MergeMarker {
  fromSeriesId: string;
  fromMigrationId: string | null;
  toSeriesId: string;
  toMigrationId: string | null;
  /** True for legacy merges with no recorded target migration id. */
  legacyNoTarget: boolean;
}

export interface ConflictMarker {
  id: string;
  aMigrationId: string;
  bMigrationId: string;
  aSeriesId: string;
  bSeriesId: string;
  severity: MigrationConflictEdgeSeverity;
  code: string;
  conflictType: string;
}

export interface SeriesLanesViewModel {
  lanes: readonly LaneVM[];
  /** Series id of the pinned baseline root (first root lane), or null when empty. */
  rootSeriesId: string | null;
  activeSeriesId: string | null;
  forkMarkers: readonly ForkMarker[];
  mergeMarkers: readonly MergeMarker[];
  conflictMarkers: readonly ConflictMarker[];
  laneCount: number;
  migrationCount: number;
  conflictCount: number;
}

/**
 * Render-facing execution status for one migration row.
 * Same backend-authoritative rule as the canvas VM: `rolled_back_at` wins,
 * then the explicit `execution_status`, then applied/error fallbacks.
 */
export function laneMigrationStatus(migration: MigrationResponse): MigrationExecutionStatus {
  if (migration.rolled_back_at) return "pending";
  if (migration.execution_status) return migration.execution_status;
  if (migration.applied) return "applied";
  if (migration.error) return "failed";
  return "pending";
}

/**
 * Defensive read of the opaque `approval_summary` object. Returns a pending
 * approval count when the backend exposes one under a known key, else null
 * (no badge — never invent a number the backend didn't send).
 */
export function pendingApprovalCount(
  approvalSummary: MigrationSeriesResponse["approval_summary"]
): number | null {
  if (!approvalSummary || typeof approvalSummary !== "object") return null;
  const record = approvalSummary as Record<string, unknown>;
  const keys = [
    "pending_approvals",
    "pending_count",
    "pending",
    "awaiting_approvals",
    "open_requests",
  ];
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

export function toSeriesLanesViewModel(tree: MigrationSeriesTreeResponse): SeriesLanesViewModel {
  const owner = new Map<string, { seriesId: string; version: string; seriesName: string }>();
  for (const row of tree.items) {
    for (const migration of row.migrations) {
      owner.set(migration.id, {
        seriesId: row.id,
        version: migration.version,
        seriesName: row.name,
      });
    }
    if (row.head_migration && !owner.has(row.head_migration.id)) {
      owner.set(row.head_migration.id, {
        seriesId: row.id,
        version: row.head_migration.version,
        seriesName: row.name,
      });
    }
    if (row.tail_migration && !owner.has(row.tail_migration.id)) {
      owner.set(row.tail_migration.id, {
        seriesId: row.id,
        version: row.tail_migration.version,
        seriesName: row.name,
      });
    }
  }

  const migrationSeries = new Map<string, string>();
  for (const row of tree.items) {
    for (const migration of row.migrations) migrationSeries.set(migration.id, row.id);
  }

  const lanes = orderLanes(tree).map((row) => toLane(row, tree.active_series_id, owner));

  const forkMarkers: ForkMarker[] = [];
  for (const lane of lanes) {
    if (lane.baseMigrationId == null) continue;
    if (lane.forkSource) {
      forkMarkers.push({
        toSeriesId: lane.seriesId,
        toMigrationId: lane.entryMigrationId,
        fromSeriesId: lane.forkSource.seriesId,
        fromSeriesName: lane.forkSource.seriesName,
        fromMigrationId: lane.forkSource.migrationId,
        fromMigrationVersion: lane.forkSource.migrationVersion,
        orphan: false,
      });
    } else {
      forkMarkers.push({
        toSeriesId: lane.seriesId,
        toMigrationId: lane.entryMigrationId,
        fromSeriesId: null,
        fromSeriesName: null,
        fromMigrationId: lane.baseMigrationId,
        fromMigrationVersion: null,
        orphan: true,
      });
    }
  }

  const mergeMarkers: MergeMarker[] = [];
  for (const row of tree.items) {
    if (row.status !== "merged" || row.merged_into_series_id == null) continue;
    mergeMarkers.push({
      fromSeriesId: row.id,
      fromMigrationId: row.head_migration?.id ?? null,
      toSeriesId: row.merged_into_series_id,
      toMigrationId: row.merged_into_migration_id,
      legacyNoTarget: row.merged_into_migration_id == null,
    });
  }

  const conflictMarkers = deriveConflictMarkers(tree.conflict_edges, migrationSeries);

  let migrationCount = 0;
  for (const lane of lanes) migrationCount += lane.migrations.length;

  return {
    lanes,
    rootSeriesId: lanes.find((lane) => lane.isRoot)?.seriesId ?? null,
    activeSeriesId: tree.active_series_id,
    forkMarkers,
    mergeMarkers,
    conflictMarkers,
    laneCount: lanes.length,
    migrationCount,
    conflictCount: conflictMarkers.length,
  };
}

/**
 * Lane order: pinned baseline roots first (active root first, then by name),
 * then every other series by name. Deterministic — unrelated changes never
 * reshuffle the rail or the center.
 */
function orderLanes(tree: MigrationSeriesTreeResponse): readonly MigrationSeriesResponse[] {
  const roots = tree.items.filter((row) => row.base_migration_id == null);
  const rest = tree.items.filter((row) => row.base_migration_id != null);
  const byName = (a: MigrationSeriesResponse, b: MigrationSeriesResponse): number =>
    a.name.localeCompare(b.name);
  roots.sort((a, b) => {
    const aActive = tree.active_series_id != null && a.id === tree.active_series_id ? 0 : 1;
    const bActive = tree.active_series_id != null && b.id === tree.active_series_id ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return byName(a, b);
  });
  rest.sort(byName);
  return [...roots, ...rest];
}

function toLane(
  row: MigrationSeriesResponse,
  activeSeriesId: string | null,
  owner: Map<string, { seriesId: string; version: string; seriesName: string }>
): LaneVM {
  const migrations = [...row.migrations]
    .sort((a, b) => a.order_index - b.order_index)
    .map((migration): LaneMigrationVM => ({
      id: migration.id,
      version: migration.version,
      label: migration.label,
      orderIndex: migration.order_index,
      parentId: migration.parent_id,
      status: laneMigrationStatus(migration),
      hasConflict: migration.has_conflict === true,
      error: migration.error ?? null,
      raw: migration,
    }));

  const isRoot = row.base_migration_id == null;
  let forkSource: ForkSourceRef | null = null;
  let orphanFork = false;
  if (!isRoot && row.base_migration_id != null) {
    const found = owner.get(row.base_migration_id);
    if (found && found.seriesId !== row.id) {
      forkSource = {
        seriesId: found.seriesId,
        seriesName: found.seriesName,
        migrationId: row.base_migration_id,
        migrationVersion: found.version,
      };
    } else if (!found) {
      orphanFork = true;
    }
  }

  return {
    seriesId: row.id,
    name: row.name,
    status: row.status,
    isActive: activeSeriesId != null ? row.id === activeSeriesId : row.is_active,
    isReadOnly: row.status !== "active",
    isRoot,
    baseMigrationId: row.base_migration_id,
    forkSource,
    orphanFork,
    headMigrationId: row.head_migration?.id ?? null,
    tailMigrationId: row.tail_migration?.id ?? null,
    entryMigrationId: row.tail_migration?.id ?? row.migrations[0]?.id ?? null,
    migrations,
    raw: row,
  };
}

function deriveConflictMarkers(
  raw: MigrationSeriesTreeResponse["conflict_edges"],
  migrationSeries: Map<string, string>
): readonly ConflictMarker[] {
  const out: ConflictMarker[] = [];
  const seen = new Set<string>();
  for (const edge of raw ?? []) {
    const aSeriesId = migrationSeries.get(edge.migration_id);
    const bSeriesId = migrationSeries.get(edge.blocker_migration_id);
    if (!aSeriesId || !bSeriesId) continue;
    const key = conflictEdgeKey(edge.migration_id, edge.blocker_migration_id);
    if (seen.has(key)) continue;
    seen.add(key);
    const [a, b] =
      edge.migration_id < edge.blocker_migration_id
        ? [edge.migration_id, edge.blocker_migration_id]
        : [edge.blocker_migration_id, edge.migration_id];
    out.push({
      id: key,
      aMigrationId: a,
      bMigrationId: b,
      aSeriesId: a === edge.migration_id ? aSeriesId : bSeriesId,
      bSeriesId: b === edge.migration_id ? aSeriesId : bSeriesId,
      severity: edge.severity,
      code: edge.code,
      conflictType: edge.conflict_type,
    });
  }
  out.sort((x, y) => {
    const weight = conflictSeverityWeight(y.severity) - conflictSeverityWeight(x.severity);
    return weight !== 0 ? weight : x.id.localeCompare(y.id);
  });
  return out;
}
