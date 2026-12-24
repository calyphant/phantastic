import type { QueryClient } from "@tanstack/svelte-query";
import {
  ACCOUNT,
  workspace,
  type Scope,
  type WorkspaceEvent,
  type WorkspaceEventName,
} from "#lib/api/index.ts";
import { areaKey, type Area } from "#lib/features/query/keys.ts";

// Which cached data each socket event makes stale (F5, "Invalidation map"). Pages never
// invalidate on a socket event by hand: they subscribe for their own state, and the cache is
// refreshed from here, debounced per key (the doc's Hydration Debounce Mandate).

/** An area or one resource of it in the workspace, or the person's own notifications. */
type Target =
  | Area
  | readonly [Area, string]
  | typeof NOTIFICATIONS
  | typeof CONNECTION
  | TableTarget
  | typeof SCHEMA_FRAME
  | typeof TABLE_DETAIL
  | MigrationTarget
  | typeof PROMOTION_RUNS
  | typeof ENVIRONMENTS;

/**
 * The notification badge and inbox are account data (task 41): an event that may have put a
 * notification in the person's inbox refreshes them, under the account scope, not the workspace.
 */
const NOTIFICATIONS = { account: "notifications" } as const;

/**
 * The one connection the event names (`connection_id`), so a page open on another connection
 * does not refetch (Phase 3 task 29). An event without the id refreshes every connection.
 */
const CONNECTION = { connection: "detail" } as const;

/**
 * One resource of the one table the event names (`connection_id`, `schema_name`, `table_name`),
 * so a grid open on another table, or another connection, does not refetch (Phase 4 D13). The
 * keys are `tablesKeys` in `features/tables/keys.ts`. An event missing any of the three
 * refreshes the resource for every table once.
 */
type TableTarget = { readonly table: "rows" | "locks" | "total" };
const TABLE_ROWS: TableTarget = { table: "rows" };
const TABLE_LOCKS: TableTarget = { table: "locks" };
/** The table's whole row count, which the export menu splits into windows (D22). */
const TABLE_TOTAL: TableTarget = { table: "total" };

/**
 * A `schema_changed` frame (Phase 5 D31). An editor frame names its schema (and its table, when
 * the change is to one): it refreshes that schema's Schema reads, under
 * `schemaKeys.ofSchema`, and the table reads, and leaves other schemas' Schema reads alone. A
 * migration frame has `schema_name: null`, since its schemas are per object, so it refreshes the
 * Schema and table reads of every schema once.
 */
const SCHEMA_FRAME = { schemaFrame: true } as const;

/**
 * `table_schema_epoch_changed` and `policy_metadata_refresh_required` (D31): the detail of each
 * table the frame's `object_schema_epochs` names, and nothing else. A frame that names no table
 * refreshes the Schema and table reads once.
 */
const TABLE_DETAIL = { tableDetail: true } as const;

const BOARD: Target = ["workspace", "board"];
const CONNECTION_LIST: Target = ["connections", "list"];
/**
 * Resources of the migrations area on the one connection the frame names (Phase 6 D9), under
 * `migrationsKeys` in `features/migrations/keys.ts`. Those marked per-migration narrow further to
 * the frame's `migration_id`. A frame missing `connection_id` refreshes the whole area once.
 */
type MigrationResource =
  | "list"
  | "apply-status"
  | "conflicts"
  | "approvals"
  | "windows"
  | "policy"
  | "tree"
  | "series"
  | "compare"
  | "merge-conflicts"
  | "pending"
  | "force-audits"
  | "events"
  | "deliveries"
  | "diagnostics";
type MigrationRowResource = "row" | "approval" | "comments" | "conflict-diff";
type MigrationTarget = {
  readonly migration: readonly (MigrationResource | MigrationRowResource)[];
};
const PER_MIGRATION = new Set<string>(["row", "approval", "comments", "conflict-diff"]);
const migration = (...resources: MigrationTarget["migration"]): MigrationTarget => ({
  migration: resources,
});
/** Promotion runs span two connections, so a promotion frame refetches every open run. */
const PROMOTION_RUNS = { runs: true } as const;
const ENVIRONMENTS = { environments: true } as const;

/**
 * The four lifecycle frames (D7): the one row is refetched and patched into the timeline's loaded
 * pages by `features/migrations/timeline/rows.svelte.ts`, so the list itself is never refetched
 * here; the lease is read again rather than assumed over (D8).
 */
const LIFECYCLE = migration("row", "apply-status", "conflicts", "tree", "pending", "events");
const MIGRATION_APPLY: readonly Target[] = [LIFECYCLE, "schema", "tables", BOARD, NOTIFICATIONS];
const APPROVAL: readonly Target[] = [
  migration("approval", "approvals", "comments", "row", "events", "deliveries"),
  NOTIFICATIONS,
];
const WINDOWS: readonly Target[] = [migration("windows", "list", "events"), NOTIFICATIONS];
const POLICY: readonly Target[] = [migration("policy", "list", "events"), NOTIFICATIONS];
const SERIES: readonly Target[] = [
  migration("tree", "series", "list", "compare", "merge-conflicts", "pending", "events"),
  NOTIFICATIONS,
];
const PROMOTION: readonly Target[] = [PROMOTION_RUNS, migration("events"), NOTIFICATIONS];
const CONFLICTS: readonly Target[] = [
  migration("conflicts", "conflict-diff", "list", "pending", "events"),
  NOTIFICATIONS,
];
/** Drift lives in the policy read's `drift` block (D22). */
const DRIFT: readonly Target[] = [migration("policy", "events"), NOTIFICATIONS];
const FORCE: readonly Target[] = [migration("force-audits", "events"), NOTIFICATIONS];
const GOVERNANCE_EVENT: readonly Target[] = [migration("events"), NOTIFICATIONS];

/**
 * Typed over every generated event name, so an event added to the schema fails `pnpm check`
 * until someone decides what it refreshes. An empty list means the event refreshes nothing
 * (kill events and toasts are handled by the socket itself).
 */
const MAP = {
  workspace_deleted: [],
  member_left: [["workspace", "members"]],
  member_joined: [["workspace", "members"]],
  // The viewer's own role is reloaded by the workspace layout, which hears this event too
  // (`features/access/freshness.ts`); the list carries each workspace's role.
  member_role_changed: [
    ["workspace", "members"],
    ["workspace", "list"],
  ],
  share_link_revoked: [["workspace", "share-links"]],
  workspace_updated: [
    ["workspace", "detail"],
    ["workspace", "list"],
  ],
  ui_toast: [NOTIFICATIONS],
  schema_changed: [SCHEMA_FRAME],
  migration_applied: MIGRATION_APPLY,
  migration_failed: MIGRATION_APPLY,
  migration_rolled_back: MIGRATION_APPLY,
  migration_apply_started: [migration("row", "apply-status", "events"), BOARD],
  table_schema_epoch_changed: [TABLE_DETAIL],
  policy_metadata_refresh_required: [TABLE_DETAIL],
  connection_capabilities_changed: [CONNECTION_LIST, CONNECTION, "extensions"],
  connection_lifecycle_changed: [CONNECTION_LIST, CONNECTION, BOARD],
  // The role gained or lost write access (connections.md, "capabilities.access"); it is also a
  // governance event with a notification. Write access gates apply, force-apply and approvals
  // across the migrations area, and the timeline shows apply state and blockers that depend on
  // it, so the area reads again whole; the policy and events reads are covered by that prefix.
  // Before Phase 6 task 10 this entry spread GOVERNANCE (the whole area); narrowing it to
  // DRIFT in a4e27b0 dropped the list and broke connections/realtime.spec.ts.
  connection_access_changed: [CONNECTION_LIST, CONNECTION, BOARD, "migrations", NOTIFICATIONS],
  backup_progress: ["backups", BOARD, NOTIFICATIONS],
  restore_session_progress: ["backups"],
  drill_progress: ["backups"],
  // Presence only: a lock says nothing about the row's values.
  row_lock_claimed: [TABLE_LOCKS],
  row_lock_released: [TABLE_LOCKS],
  // Rows were written through the table editor; the frame carries no values (Phase 4 D13).
  table_rows_changed: [TABLE_ROWS, TABLE_TOTAL],
  migration_approval_requested: APPROVAL,
  migration_approval_approved: APPROVAL,
  migration_approval_rejected: APPROVAL,
  migration_approval_cancelled: APPROVAL,
  migration_approval_expired: APPROVAL,
  migration_approval_commented: APPROVAL,
  migration_force_applied: [...MIGRATION_APPLY, migration("force-audits")],
  migration_force_audit_retention_updated: FORCE,
  migration_apply_blocked: GOVERNANCE_EVENT,
  migration_apply_failed: MIGRATION_APPLY,
  migration_apply_window_created: WINDOWS,
  migration_apply_window_updated: WINDOWS,
  migration_apply_window_deleted: WINDOWS,
  migration_governance_policy_updated: POLICY,
  migration_conflict_detected: CONFLICTS,
  migration_conflict_resolved: CONFLICTS,
  migration_conflict_ai_explained: CONFLICTS,
  migration_conflict_converted_to_rename: CONFLICTS,
  migration_split: CONFLICTS,
  migration_promotion_status_changed: PROMOTION,
  migration_promotion_imported: PROMOTION,
  migration_promotion_apply_started: PROMOTION,
  migration_promotion_applied: [...MIGRATION_APPLY, PROMOTION_RUNS],
  migration_promotion_cancel_requested: PROMOTION,
  migration_promotion_cancelled: PROMOTION,
  migration_promotion_drift_checked: PROMOTION,
  migration_promotion_item_applying: PROMOTION,
  migration_promotion_item_applied: [...MIGRATION_APPLY, PROMOTION_RUNS],
  migration_promotion_item_already_applied: PROMOTION,
  migration_promotion_item_failed: PROMOTION,
  migration_promotion_environment_created: [ENVIRONMENTS, ...GOVERNANCE_EVENT],
  migration_promotion_environment_updated: [ENVIRONMENTS, ...GOVERNANCE_EVENT],
  migration_promotion_environment_deleted: [ENVIRONMENTS, ...GOVERNANCE_EVENT],
  migration_series_created: SERIES,
  migration_series_updated: SERIES,
  migration_series_switched: [...SERIES, "schema", "tables"],
  migration_series_archived: SERIES,
  migration_series_restored: SERIES,
  migration_series_merged: SERIES,
  migration_series_rebased: SERIES,
  migration_series_deleted: SERIES,
  // The live database changed outside the console. Since 2026-11-30 that includes triggers
  // (`triggers_changed`, with equal schema fingerprints), which the table reads now carry, so the
  // structure is read again whatever changed.
  external_drift_detected: [...DRIFT, "schema", "tables"],
  // Three scans in a row failed, so drift is no longer being watched on that connection.
  drift_scan_failing: DRIFT,
  external_drift_captured: [...DRIFT, migration("list"), "schema", "tables"],
} as const satisfies Record<WorkspaceEventName, readonly Target[]>;

/** The doc's minimum; the server batches at the same interval. */
const DEBOUNCE_MS = 250;

/** The trailing-debounced invalidation for one workspace's cache. */
export interface Invalidator {
  /**
   * Mark what `event` makes stale. Repeats inside the window collapse to one refetch per key. The
   * event itself narrows a target to the entity it names, where the map asks for that.
   */
  event(name: WorkspaceEventName, payload?: WorkspaceEvent): void;
  /** An event this build does not know: refetch every live key of the workspace. */
  everything(): void;
  /** Cancel what is pending, on teardown. */
  dispose(): void;
}

export function createInvalidator(queryClient: QueryClient, workspaceId: string): Invalidator {
  const scope = workspace(workspaceId);
  const pending = new Map<string, ReturnType<typeof setTimeout>>();

  type Parts = Parameters<typeof areaKey> extends [Scope, ...infer Rest] ? Rest : never;

  function schedule(parts: Parts, keyScope: Scope = scope, entity?: string | readonly string[]) {
    // One entity under the resource, when the event names it (a connection id, or a table).
    const tail = entity === undefined ? [] : typeof entity === "string" ? [entity] : [...entity];
    const id = JSON.stringify([keyScope === scope ? "ws" : "account", ...parts, ...tail]);
    const previous = pending.get(id);
    if (previous) clearTimeout(previous);
    pending.set(
      id,
      setTimeout(() => {
        pending.delete(id);
        // Active queries refetch; inactive ones are marked stale and refetch when next used.
        void queryClient.invalidateQueries({ queryKey: areaKey(keyScope, ...parts).concat(tail) });
      }, DEBOUNCE_MS)
    );
  }

  const connectionOf = (payload: WorkspaceEvent | undefined): string | undefined => {
    const id = payload && "connection_id" in payload ? payload.connection_id : undefined;
    return typeof id === "string" && id ? id : undefined;
  };

  /** The connection, schema and table an event names, or `undefined` when any is missing. */
  const tableOf = (payload: WorkspaceEvent | undefined): readonly string[] | undefined => {
    const id = connectionOf(payload);
    const record = payload as Partial<Record<"schema_name" | "table_name", unknown>> | undefined;
    const schema = record?.schema_name;
    const table = record?.table_name;
    return id && typeof schema === "string" && schema && typeof table === "string" && table
      ? [id, schema, table]
      : undefined;
  };

  /** The tables a frame's `object_schema_epochs` names, as `[connection, schema, table]`. */
  const tablesOf = (payload: WorkspaceEvent | undefined): (readonly string[])[] => {
    const id = connectionOf(payload);
    const epochs =
      payload && "object_schema_epochs" in payload && Array.isArray(payload.object_schema_epochs)
        ? payload.object_schema_epochs
        : [];
    if (!id) return [];
    const seen = new Set<string>();
    const out: (readonly string[])[] = [];
    for (const epoch of epochs) {
      if (epoch.object_type !== "table" || !epoch.schema_name || !epoch.table_name) continue;
      const key = JSON.stringify([epoch.schema_name, epoch.table_name]);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([id, epoch.schema_name, epoch.table_name]);
    }
    return out;
  };

  function schemaFrame(payload: WorkspaceEvent | undefined) {
    const id = connectionOf(payload);
    const schema =
      payload && "schema_name" in payload && typeof payload.schema_name === "string"
        ? payload.schema_name
        : null;
    // The table reads hold columns the grid shows, so they refresh on any structural change.
    schedule(["tables"]);
    if (id && schema) schedule(["schema", "by-schema"], scope, [id, schema]);
    else schedule(["schema"]);
  }

  function tableDetail(payload: WorkspaceEvent | undefined) {
    const tables = tablesOf(payload);
    if (tables.length === 0) {
      schedule(["schema"]);
      schedule(["tables"]);
      return;
    }
    for (const table of tables) schedule(["tables", "detail"], scope, table);
  }

  const migrationOf = (payload: WorkspaceEvent | undefined): string | undefined => {
    const id = payload && "migration_id" in payload ? payload.migration_id : undefined;
    return typeof id === "string" && id ? id : undefined;
  };

  /**
   * One connection's migrations resources (D9). A per-migration resource without the frame's
   * `migration_id` refreshes that resource for every migration of the connection.
   */
  function migrationTargets(resources: MigrationTarget["migration"], payload?: WorkspaceEvent) {
    const connection = connectionOf(payload);
    if (!connection) {
      schedule(["migrations"]);
      return;
    }
    const id = migrationOf(payload);
    for (const resource of resources) {
      const entity =
        PER_MIGRATION.has(resource) && id ? [connection, resource, id] : [connection, resource];
      schedule(["migrations"], scope, entity);
    }
  }

  return {
    event(name, payload) {
      const targets = MAP[name] as readonly Target[];
      // An event that should name its connection but does not refreshes the whole area once, so
      // no part of it is fetched twice.
      const whole =
        targets.some((t) => typeof t === "object" && "connection" in t) && !connectionOf(payload);
      for (const target of targets) {
        if (typeof target === "string") schedule([target]);
        else if ("account" in target) schedule([target.account], ACCOUNT);
        else if ("table" in target) schedule(["tables", target.table], scope, tableOf(payload));
        else if ("schemaFrame" in target) schemaFrame(payload);
        else if ("tableDetail" in target) tableDetail(payload);
        else if ("migration" in target) migrationTargets(target.migration, payload);
        else if ("runs" in target) schedule(["migrations", "run"]);
        else if ("environments" in target) schedule(["migrations", "environments"]);
        else if ("connection" in target) {
          const id = connectionOf(payload);
          if (id) schedule(["connections", target.connection], scope, id);
          else schedule(["connections"]);
        } else if (!(whole && target[0] === "connections")) schedule([...target]);
      }
    },
    everything() {
      // Every key of the workspace starts with its id (F3), so this one prefix covers them all.
      schedule([]);
    },
    dispose() {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    },
  };
}
