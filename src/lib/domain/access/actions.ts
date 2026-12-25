import type { PlanLimits, WorkspaceRole } from "#lib/api/index.ts";

// Every action a control can ask about, named once (foundations.md, F2). Each row is copied from
// the Roles table, or the role rule, of the area plan cited beside it. The backend stays the gate
// (C7): this table only decides what the console offers.

/** Higher outranks lower. A new role in the schema fails `pnpm check` here until it is ranked. */
export const ROLE_RANK = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4,
} as const satisfies Record<WorkspaceRole, number>;

/** A numeric plan limit an action consumes, named by its field in the generated `PlanLimits`. */
export type PlanLimitKey = {
  [K in keyof PlanLimits]: PlanLimits[K] extends number ? K : never;
}[keyof PlanLimits];

export interface ActionRule {
  /** The lowest workspace role that may do it. */
  min: WorkspaceRole;
  /** Changes something. Writes are refused to guests, impersonation and unknown state. */
  write: boolean;
  /** A share-link guest may do it (reads only; the backend refuses guests every write). */
  guest?: true;
  /** Needs a connection whose role can write (`capabilities.access.can_write === "yes"`). */
  writableConnection?: true;
  /**
   * Also needs `CREATE` on the default schema (`capabilities.access.can_ddl === true`): schema
   * changes, migration apply, rollback and rewind, and restore (connections.md, "capabilities.access").
   */
  ddl?: true;
  /**
   * Needs the connection's write access to be known, not `yes`: a schema-change preview runs as
   * the role and rolls back, and one registered for later is allowed on a read-only connection,
   * but both are refused while access is unverified (schema-editor.md, "Connection privilege").
   */
  verifiedAccess?: true;
  /** Refused while the connection is `baseline_required`: migration operations are blocked. */
  baseline?: true;
  /** Consumes this plan limit; refused once the caller reports it reached. */
  limit?: PlanLimitKey;
  /**
   * The person's own account, not a workspace: no role applies. An account session may do it;
   * a guest and an impersonation (when it writes) may not (D7).
   */
  account?: true;
}

const read = (min: WorkspaceRole, extra: Partial<ActionRule> = {}): ActionRule => ({
  min,
  write: false,
  ...extra,
});
const write = (min: WorkspaceRole, extra: Partial<ActionRule> = {}): ActionRule => ({
  min,
  write: true,
  ...extra,
});
/** An account action. `min` is unused for these; viewer keeps the rule's type whole. */
const own = (write: boolean): ActionRule => ({ min: "viewer", write, account: true });

export const ACTIONS = {
  // plan/rebuild/workspace.md, "Roles"
  "workspace.read": read("viewer", { guest: true }),
  "workspace.rename": write("admin"),
  "members.invite": write("admin", { limit: "workspace_members" }),
  "members.manage": write("admin"),
  "invites.manage": write("admin"),
  "share_links.manage": write("admin"),
  "audit.read": read("admin"),
  "workspace.subdomain": write("owner"),
  "workspace.default_schema": write("owner"),
  "workspace.security_policy": write("owner"),
  "workspace.ca_bundle": write("owner"),
  "workspace.transfer": write("owner"),
  "workspace.delete": write("owner"),
  // teams.md, `DELETE /workspaces/{id}/leave`: any member; a sole owner is refused with a 400
  "workspace.leave": write("viewer"),
  // users.md, "API key scope": any member may create a key, whose scope is only a ceiling (D3)
  "workspace.api_keys": write("viewer"),

  // plan/rebuild/support.md, "Workspace side" (owner and admin list and revoke grants)
  "support_access.manage": write("admin"),

  // plan/rebuild/connections.md, "Settings" and the lifecycle table; the minimum roles are from
  // the authorization matrix in src/docs/api/connections.md, which the plan does not tabulate
  "connections.read": read("viewer", { guest: true }),
  "connections.create": write("viewer", { limit: "connections" }),
  // POST /{id}/ping and /refresh: any member, a guest is refused (authorization matrix, D7)
  "connections.ping": write("viewer"),
  "connections.refresh": write("viewer"),
  // PATCH and POST /{id}/ssl-mode
  "connections.edit": write("editor"),
  // POST /{id}/baseline/retry and /baseline/reonboard
  "connections.baseline": write("admin"),
  "connections.delete": write("admin"),
  "connections.ca_bundle": write("owner"),

  // plan/rebuild/schema.md, "Roles"
  "schema.read": read("viewer", { guest: true }),
  // Preview and register (pending, review_required) on any verified connection; applying now or in
  // the background is `schema.apply`, which the flow uses to choose the modes it offers.
  "schema.change": write("editor", { verifiedAccess: true, baseline: true }),
  "schema.apply": write("editor", { writableConnection: true, ddl: true, baseline: true }),
  // RLS, policies and grants are schema changes like any other: the Permission Guard lets editors
  // make them (schema-editor.md), so there is no separate security action (Phase 5 D12).

  // plan/rebuild/spreadsheet.md, "Cannot write" (role viewer, guest or READ_ONLY_CONNECTION)
  "rows.read": read("viewer", { guest: true }),
  "rows.write": write("editor", { writableConnection: true }),
  // An export moves up to the plan's cap of rows into a file, so guests are refused (tables.md).
  "rows.export": read("viewer"),
  // Selecting cells and copying them takes values out of the console too, so a share-link guest
  // may look at rows but not copy them (the same rule as export and print).
  "rows.copy": read("viewer"),
  // Stored on the connection, not in the database, so a read-only connection does not block
  // them (Phase 4 D20).
  "tables.display_column": write("admin"),
  "tables.mask": write("admin"),

  // plan/rebuild/migrations.md, "Roles", with Phase 6 D2 and D3. Share-link guests of this
  // workspace read every viewer page (question 80); every write stays refused to them.
  "migration.read": read("viewer", { guest: true }),
  "migration.create": write("editor", { baseline: true }),
  "migration.apply": write("editor", { writableConnection: true, ddl: true, baseline: true }),
  "migration.comment": write("editor"),
  // Rollback, rollback-to and rewind apply write to the target database.
  "migration.revert": write("admin", { writableConnection: true, ddl: true, baseline: true }),
  // Series lifecycle, approval review, windows, retention, verify, deliveries and diagnostics:
  // none of them writes to the target database, so no connection gate applies.
  "migration.manage": write("admin"),
  // The promotion run writes to its target connection, whose access the run page checks.
  "migration.promote": write("admin"),
  // Editor floor (question 82). Whether an editor may is the policy's
  // `active_series_switch_allowed_roles`, read by `canActivateSeries`.
  "migration.activate": write("editor"),
  "migration.governance": write("owner"),

  // plan/rebuild/query-and-ai.md, "Roles" and Phase 7 D2 / Q97: guests may read via /query and
  // call /ai/* read/assist routes; AI schema-change and sql/migration require editor+ role and
  // write+ API-key scope without needing a writable database connection.
  "query.run": read("viewer", { guest: true }),
  "query.write": write("editor", { writableConnection: true }),
  "queries.save": write("viewer", { limit: "saved_queries" }),
  "ai.use": read("viewer", { guest: true }),
  "ai.register": write("editor", { limit: "ai_requests_per_day" }),

  // plan/rebuild/import.md, "Rules" (editor and above on a writable connection)
  "import.run": write("editor", { writableConnection: true, limit: "max_concurrent_imports" }),

  // src/docs/api/extensions.md, "Access rules" (Phase 5 D12): an extension dry run sends nothing to
  // the database, so the preview and "Save for later" need no verified access; applying now or in
  // the background is `schema.apply`.
  "extensions.change": write("editor"),

  // plan/rebuild/backups.md, "Restore wizard", with the minimum roles from the authorization
  // matrix in src/docs/api/backups.md
  "backups.read": read("viewer"),
  "backups.create": write("editor", { limit: "backups" }),
  "backups.admin": write("admin"),
  "restore.read": read("editor"),
  "restore.run": write("editor", { writableConnection: true, ddl: true }),
  "restore.rewind": write("admin", { writableConnection: true, ddl: true }),

  // plan/rebuild/monitoring.md (execute needs editor on a writable connection)
  "monitoring.read": read("viewer"),
  "monitoring.execute": write("editor", { writableConnection: true }),

  // plan/rebuild/billing.md (workspace billing is owner and admin; the API answers 404 to others)
  "billing.manage": write("admin"),

  // plan/rebuild/account.md, "Profile", "Security", "Preferences", "API keys" and "Delete account";
  // impersonation is read-only there (F2, D7)
  "account.profile": own(true),
  "account.security": own(true),
  "account.preferences": own(true),
  "account.api_keys": own(true),
  "account.delete": own(true),
  // plan/rebuild/account.md, "Notifications" (read, pin, archive and delete are the person's own)
  "notifications.write": own(true),
} as const satisfies Record<string, ActionRule>;

export type Action = keyof typeof ACTIONS;

/**
 * The roles ranked strictly below `role`, highest first: what an actor may invite to, change a
 * member to, or act on (teams.md allows only roles below the caller's own). A role this build
 * does not rank gets none, so an unknown role can never hand out one (fails closed).
 */
export function rolesBelow(role: string | null | undefined): WorkspaceRole[] {
  if (typeof role !== "string" || !Object.hasOwn(ROLE_RANK, role)) return [];
  const rank = ROLE_RANK[role as WorkspaceRole];
  return (Object.keys(ROLE_RANK) as WorkspaceRole[])
    .filter((r) => ROLE_RANK[r] < rank)
    .sort((a, b) => ROLE_RANK[b] - ROLE_RANK[a]);
}
