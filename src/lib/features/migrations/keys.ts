import type {
  ApplyWindowFilters,
  ApprovalCommentFilters,
  ApprovalRequestFilters,
  DeliveryFilters,
  EventFilters,
  ForceAuditFilters,
  Scope,
} from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

// The migrations area's query keys (Phase 6 task 9). Every key of one connection is
// `[scope, "migrations", connectionId, resource, ...]`, so the realtime map can refetch exactly the
// resources a frame names, on exactly the connection it names, and nothing of another connection
// (D9). Promotion runs and environments belong to the workspace, not one connection: a run spans
// two connections and a frame may name either, so runs share the `"run"` prefix instead.

/** The filters of a list, as a key part: `undefined` fields are dropped so equal filters share a key. */
type Filters = Record<string, string | number | boolean | null | undefined>;
const part = (filters: Filters) =>
  Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined)) as {
    [key: string]: string | number | boolean | null;
  };

const of = (
  scope: Scope,
  connectionId: string,
  resource: string,
  ...rest: Parameters<typeof scopedKey>[3][]
) => scopedKey(scope, "migrations", connectionId, resource, ...rest);

export const migrationsKeys = {
  /** Everything of one connection: the prefix a reconnect or an unknown frame refetches. */
  connection: (scope: Scope, connectionId: string) => scopedKey(scope, "migrations", connectionId),
  policy: (scope: Scope, connectionId: string, environmentId?: string | null) =>
    of(scope, connectionId, "policy", ...(environmentId ? [environmentId] : [])),
  /** The timeline's infinite query; a `table_name` filter is its own list, paged by the server (D4). */
  list: (scope: Scope, connectionId: string, tableName?: string | null) =>
    of(scope, connectionId, "list", tableName ?? null),
  /** One row, read by the detail page and by a frame's refetch (D7). */
  row: (scope: Scope, connectionId: string, migrationId: string) =>
    of(scope, connectionId, "row", migrationId),
  /** Pending rows of every series, for the rebase and squash target pickers (D16). */
  pending: (scope: Scope, connectionId: string) => of(scope, connectionId, "pending"),
  applyStatus: (scope: Scope, connectionId: string) => of(scope, connectionId, "apply-status"),
  conflicts: (scope: Scope, connectionId: string) => of(scope, connectionId, "conflicts"),
  conflictDiff: (scope: Scope, connectionId: string, migrationId: string, schemaName: string) =>
    of(scope, connectionId, "conflict-diff", migrationId, schemaName),
  approval: (scope: Scope, connectionId: string, migrationId: string) =>
    of(scope, connectionId, "approval", migrationId),
  approvals: (scope: Scope, connectionId: string, filters: ApprovalRequestFilters) =>
    of(scope, connectionId, "approvals", part(filters)),
  comments: (
    scope: Scope,
    connectionId: string,
    migrationId: string,
    filters: ApprovalCommentFilters
  ) => of(scope, connectionId, "comments", migrationId, part(filters)),
  windows: (scope: Scope, connectionId: string, filters: ApplyWindowFilters) =>
    of(scope, connectionId, "windows", part(filters)),
  forceAudits: (scope: Scope, connectionId: string, filters: ForceAuditFilters) =>
    of(scope, connectionId, "force-audits", part(filters)),
  events: (scope: Scope, connectionId: string, filters: EventFilters) =>
    of(scope, connectionId, "events", part(filters)),
  verify: (scope: Scope, connectionId: string) => of(scope, connectionId, "verify"),
  deliveries: (scope: Scope, connectionId: string, filters: DeliveryFilters) =>
    of(scope, connectionId, "deliveries", part(filters)),
  diagnostics: (scope: Scope, connectionId: string) => of(scope, connectionId, "diagnostics"),
  /** Completed backups of this connection, for the backup step of an apply (D12). */
  backups: (scope: Scope, connectionId: string) => of(scope, connectionId, "backups"),
  /** The one series tree read the switcher, the canvas and the list share (D23). */
  tree: (scope: Scope, connectionId: string) => of(scope, connectionId, "tree"),
  series: (scope: Scope, connectionId: string, seriesId: string) =>
    of(scope, connectionId, "series", seriesId),
  compare: (scope: Scope, connectionId: string, source: string, target: string) =>
    of(scope, connectionId, "compare", source, target),
  mergeConflicts: (scope: Scope, connectionId: string, source: string, target: string) =>
    of(scope, connectionId, "merge-conflicts", source, target),
  /** Every promotion run in the workspace: the prefix a promotion frame refetches (D9). */
  runs: (scope: Scope) => scopedKey(scope, "migrations", "run"),
  run: (scope: Scope, runId: string) => scopedKey(scope, "migrations", "run", runId),
  /** One run's signed bundle: read after the drift check stages it (D27). */
  bundle: (scope: Scope, runId: string) => scopedKey(scope, "migrations", "run", runId, "bundle"),
  environments: (scope: Scope) => scopedKey(scope, "migrations", "environments"),
};
