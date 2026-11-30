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
  Area | readonly [Area, string] | typeof NOTIFICATIONS | typeof CONNECTION | TableTarget;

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

const BOARD: Target = ["workspace", "board"];
const CONNECTION_LIST: Target = ["connections", "list"];
const MIGRATION_APPLY: readonly Target[] = ["migrations", "schema", "tables", BOARD, NOTIFICATIONS];
const GOVERNANCE: readonly Target[] = ["migrations", NOTIFICATIONS];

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
  schema_changed: ["schema", "tables"],
  migration_applied: MIGRATION_APPLY,
  migration_failed: MIGRATION_APPLY,
  migration_rolled_back: MIGRATION_APPLY,
  migration_apply_started: ["migrations", BOARD],
  table_schema_epoch_changed: ["schema", "tables"],
  policy_metadata_refresh_required: ["schema"],
  connection_capabilities_changed: [CONNECTION_LIST, CONNECTION, "extensions"],
  connection_lifecycle_changed: [CONNECTION_LIST, CONNECTION, BOARD],
  // The role gained or lost write access (connections.md, "capabilities.access"); it is also a
  // governance event with a notification.
  connection_access_changed: [CONNECTION_LIST, CONNECTION, BOARD, ...GOVERNANCE],
  backup_progress: ["backups", BOARD, NOTIFICATIONS],
  restore_session_progress: ["backups"],
  drill_progress: ["backups"],
  // Presence only: a lock says nothing about the row's values.
  row_lock_claimed: [TABLE_LOCKS],
  row_lock_released: [TABLE_LOCKS],
  // Rows were written through the table editor; the frame carries no values (Phase 4 D13).
  table_rows_changed: [TABLE_ROWS, TABLE_TOTAL],
  migration_approval_requested: GOVERNANCE,
  migration_approval_approved: GOVERNANCE,
  migration_approval_rejected: GOVERNANCE,
  migration_approval_cancelled: GOVERNANCE,
  migration_approval_expired: GOVERNANCE,
  migration_approval_commented: GOVERNANCE,
  migration_force_applied: MIGRATION_APPLY,
  migration_force_audit_retention_updated: GOVERNANCE,
  migration_apply_blocked: GOVERNANCE,
  migration_apply_failed: MIGRATION_APPLY,
  migration_apply_window_created: GOVERNANCE,
  migration_apply_window_updated: GOVERNANCE,
  migration_apply_window_deleted: GOVERNANCE,
  migration_governance_policy_updated: GOVERNANCE,
  migration_conflict_detected: GOVERNANCE,
  migration_conflict_resolved: GOVERNANCE,
  migration_conflict_ai_explained: GOVERNANCE,
  migration_conflict_converted_to_rename: GOVERNANCE,
  migration_split: GOVERNANCE,
  migration_promotion_status_changed: GOVERNANCE,
  migration_promotion_imported: GOVERNANCE,
  migration_promotion_apply_started: GOVERNANCE,
  migration_promotion_applied: MIGRATION_APPLY,
  migration_promotion_cancel_requested: GOVERNANCE,
  migration_promotion_cancelled: GOVERNANCE,
  migration_promotion_drift_checked: GOVERNANCE,
  migration_promotion_item_applying: GOVERNANCE,
  migration_promotion_item_applied: MIGRATION_APPLY,
  migration_promotion_item_already_applied: GOVERNANCE,
  migration_promotion_item_failed: GOVERNANCE,
  migration_promotion_environment_created: GOVERNANCE,
  migration_promotion_environment_updated: GOVERNANCE,
  migration_promotion_environment_deleted: GOVERNANCE,
  migration_series_created: GOVERNANCE,
  migration_series_updated: GOVERNANCE,
  migration_series_switched: [...GOVERNANCE, "schema", "tables"],
  migration_series_archived: GOVERNANCE,
  migration_series_restored: GOVERNANCE,
  migration_series_merged: GOVERNANCE,
  migration_series_rebased: GOVERNANCE,
  migration_series_deleted: GOVERNANCE,
  // The live database changed outside the console. Since 2026-11-30 that includes triggers
  // (`triggers_changed`, with equal schema fingerprints), which the table reads now carry, so the
  // structure is read again whatever changed.
  external_drift_detected: [...GOVERNANCE, "schema", "tables"],
  // Three scans in a row failed, so drift is no longer being watched on that connection.
  drift_scan_failing: GOVERNANCE,
  external_drift_captured: [...GOVERNANCE, "schema", "tables"],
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
