import type { AuditAction, AuditEntry, WorkspaceMemberItem } from "#lib/api/index.ts";
import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
import { m } from "#paraglide/messages.js";

// One renderer per audit action (task 46, D2). The table is typed over every action the schema
// lists, so a new action fails `pnpm check` until someone says how it reads. A renderer only
// summarises: the raw `diff` and `meta` stay in the expandable row, uninterpreted. `ip_address`
// is never read here (audit.md).

/** The entry type that carries action `A`; some members of the union share two or more actions. */
type EntryOf<A extends AuditAction> = AuditEntry extends infer E
  ? E extends AuditEntry
    ? A extends E["action"]
      ? E
      : never
    : never
  : never;

/** What a row shows: a one-line summary, and where it leads when that page exists. */
export interface Rendered {
  summary: string;
  href: string | null;
}

/** The pages an audit row may lead to, by the connection the entry names. */
const CONNECTION_PAGES = {
  connection: "/w/[workspaceId]/c/[connectionId]",
  migrations: "/w/[workspaceId]/c/[connectionId]/migrations",
  backups: "/w/[workspaceId]/c/[connectionId]/backups",
  tables: "/w/[workspaceId]/c/[connectionId]/tables",
} as const satisfies Record<string, RouteId>;

type Ctx = { workspaceId: string; pages?: ReadonlySet<RouteId> };

const link = (
  ctx: Ctx,
  page: keyof typeof CONNECTION_PAGES,
  connectionId: string | null | undefined
): string | null => {
  const route = CONNECTION_PAGES[page];
  if (!connectionId || !pageExists(route, ctx.pages)) return null;
  return pathOf(route, { workspaceId: ctx.workspaceId, connectionId });
};

const STATEMENTS = {
  read: m.audit_statement_read,
  write: m.audit_statement_write,
  ddl: m.audit_statement_ddl,
  unknown: m.audit_statement_unknown,
} satisfies Record<EntryOf<"query.execute">["meta"]["statement_class"], () => string>;

/** What a query attempt ended in (`query.outcome`, audit.md). */
const OUTCOMES = {
  ok: m.audit_query_outcome_ok,
  error: m.audit_query_outcome_error,
  rolled_back: m.audit_query_outcome_rolled_back,
  registered: m.audit_query_outcome_registered,
  refused: m.audit_query_outcome_refused,
} satisfies Record<EntryOf<"query.outcome">["meta"]["outcome"], () => string>;

/** Support and recovery rows name who acted in `meta.actor`; it is a fixed label, not a person. */
const actorLabel = (actor: string): string =>
  actor === "Calyphant support"
    ? m.audit_support_actor()
    : actor === "account owner"
      ? m.audit_recovery_owner()
      : actor;

const plain = (summary: string): Rendered => ({ summary, href: null });

type Renderers = { [A in AuditAction]: (entry: EntryOf<A>, ctx: Ctx) => Rendered };

const RENDERERS: Renderers = {
  "admin.user_banned": () => plain(m.audit_user_banned()),
  "admin.user_unbanned": () => plain(m.audit_user_unbanned()),
  "admin.user_ban_attempt_failed": (e) => plain(m.audit_user_ban_failed({ error: e.meta.error })),
  "admin.force_verify": () => plain(m.audit_force_verify()),
  "admin.user_deleted": (e) => plain(m.audit_user_deleted({ email: e.diff.deleted_email })),
  "admin.temp_user_deleted": (e) =>
    plain(m.audit_temp_user_deleted({ email: e.diff.deleted_email })),
  "admin.api_key_revoked": (e) => plain(m.audit_api_key_revoked({ name: e.diff.key_name })),
  "admin.user_impersonated": (e) =>
    plain(m.audit_user_impersonated({ email: e.meta.impersonated_email })),
  "admin.user_data_exported": (e) => plain(m.audit_user_exported({ email: e.meta.exported_email })),
  "admin.temp_user_created": (e) =>
    plain(m.audit_temp_user_created({ days: e.diff.expires_in_days })),
  "admin.rate_limit_override_set": (e) =>
    plain(m.audit_rate_override_set({ endpoint: e.diff.endpoint })),
  "admin.rate_limit_override_removed": (e) =>
    plain(m.audit_rate_override_removed({ endpoint: e.diff.endpoint })),
  "admin.workspace_subdomain_update": (e) =>
    plain(m.audit_subdomain_update({ after: e.diff.after ?? "–" })),
  "admin.workspace_deleted": (e) =>
    plain(m.audit_workspace_deleted({ name: e.diff.workspace_name })),
  "admin.workspace_viewed": () => plain(m.audit_workspace_viewed()),
  "admin.workspace_data_exported": () => plain(m.audit_workspace_exported()),
  "admin.workspace_owner_restored": (e) =>
    plain(m.audit_owner_restored({ email: e.diff.new_owner_email })),
  "admin.workspace_ownership_transferred": (e) =>
    plain(m.audit_owner_transferred({ email: e.diff.new_owner_email })),
  "admin.ai_credit_grant": (e) => plain(m.audit_ai_credit_grant({ quantity: e.diff.quantity })),
  "admin.ai_credit_deduct": (e) => plain(m.audit_ai_credit_deduct({ quantity: e.diff.quantity })),
  "admin.subscription_cancelled": () => plain(m.audit_subscription_cancelled()),
  "admin.subscription_cancel_failed": () => plain(m.audit_subscription_cancel_failed()),
  "admin.payment_refunded": () => plain(m.audit_payment_refunded()),
  "admin.migration_rollback": (e) =>
    plain(m.audit_migration_rollback({ label: e.diff.migration_label })),
  "admin.migration_force_applied": (e) =>
    plain(m.audit_migration_force_applied({ label: e.diff.migration_label })),
  "admin.connection_unlocked": (e, ctx) => ({
    summary: m.audit_connection_unlocked({ name: e.diff.connection_name }),
    href: link(ctx, "connection", e.resource_id),
  }),
  "admin.connection_deleted": (e) =>
    plain(m.audit_connection_admin_deleted({ name: e.diff.connection_name })),
  "admin.system_flag_set": () => plain(m.audit_system_flag()),
  "admin.system_setting_changed": () => plain(m.audit_system_setting()),
  "admin.diagnostics.overview": () => plain(m.audit_diagnostics_overview()),
  "admin.diagnostics.single": () => plain(m.audit_diagnostics_single()),
  "admin.extensions.recalculate": () => plain(m.audit_extensions_recalculate()),
  "admin.flag.set": (e) => plain(m.audit_flag_set({ flag: e.diff.flag })),
  "admin.flag.removed": (e) => plain(m.audit_flag_removed({ flag: e.diff.flag })),
  "platform.catalog.upsert": (e) => plain(m.audit_catalog_upsert({ name: e.meta.display_name })),
  "table.export": (e, ctx) => ({
    summary: m.audit_table_export({
      schema: e.meta.schema,
      table: e.meta.table,
      rows: e.diff.rows_exported,
    }),
    href: link(ctx, "tables", e.meta.connection_id),
  }),
  "table_row.insert": (e, ctx) => row(m.audit_row_insert, e, ctx),
  "table_row.update": (e, ctx) => row(m.audit_row_update, e, ctx),
  "table_row.delete": (e, ctx) => row(m.audit_row_delete, e, ctx),
  "query.execute": (e, ctx) => ({
    summary: m.audit_query_execute({ statement: STATEMENTS[e.meta.statement_class]() }),
    href: link(ctx, "connection", e.resource_id),
  }),
  // A registered or refused schema change is the migration registry's to finish, so it leads to
  // the connection's migrations; every other outcome to the connection.
  "query.outcome": (e, ctx) => ({
    summary: OUTCOMES[e.meta.outcome](),
    href: link(
      ctx,
      e.meta.outcome === "registered" || e.meta.outcome === "refused" ? "migrations" : "connection",
      e.resource_id
    ),
  }),
  "connection.create": (e, ctx) => ({
    summary: m.audit_connection_create({ name: e.meta.name ?? m.audit_unnamed() }),
    href: link(ctx, "connection", e.resource_id),
  }),
  "connection.delete": () => plain(m.audit_connection_delete()),
  "migration.applied": (e, ctx) => ({
    summary: m.audit_migration_applied({ label: e.meta.label }),
    href: link(ctx, "migrations", e.meta.connection_id),
  }),
  "backup.create": (e, ctx) => ({
    summary: m.audit_backup_create(),
    href: link(ctx, "backups", e.meta.connection_id),
  }),
  "backup.recreate_tables": (e, ctx) => ({
    summary: m.audit_backup_recreate_tables({ count: e.meta.tables.length }),
    href: link(ctx, "backups", e.meta.connection_id),
  }),
  "backup.restore": (e, ctx) => ({
    summary: m.audit_backup_restore(),
    href: link(ctx, "backups", e.meta.connection_id),
  }),
  "backup.delete": (e, ctx) => ({
    summary: m.audit_backup_delete(),
    href: link(ctx, "backups", e.meta.connection_id),
  }),
  "support.access_requested": (e) =>
    plain(m.audit_support_requested({ actor: actorLabel(e.meta.actor), ticket: e.meta.ticket })),
  "support.code_rejected": (e) =>
    plain(m.audit_support_code_rejected({ actor: actorLabel(e.meta.actor) })),
  "support.access_granted": (e) =>
    plain(m.audit_support_granted({ actor: actorLabel(e.meta.actor), ticket: e.meta.ticket })),
  "support.access_revoked": (e) =>
    plain(m.audit_support_revoked({ actor: actorLabel(e.meta.actor), ticket: e.meta.ticket })),
  "support.session_ended": (e) =>
    plain(m.audit_support_ended({ actor: actorLabel(e.meta.actor), ticket: e.meta.ticket })),
  "support.action_refused": (e, ctx) => ({
    summary: m.audit_support_refused({
      actor: actorLabel(e.meta.actor),
      action: e.meta.action,
      ticket: e.meta.ticket,
    }),
    href: link(ctx, "connection", e.resource_id),
  }),
  "support.action": (e, ctx) => ({
    summary: m.audit_support_action({
      actor: actorLabel(e.meta.actor),
      action: e.meta.action,
      ticket: e.meta.ticket,
    }),
    href: link(ctx, "connection", e.resource_id),
  }),
  "recovery.case_opened": (e) =>
    plain(m.audit_recovery_opened({ actor: actorLabel(e.meta.actor), ticket: e.meta.ticket })),
  "recovery.identity_verified": (e) =>
    plain(m.audit_recovery_verified({ actor: actorLabel(e.meta.actor) })),
  "recovery.sessions_revoked": (e) =>
    plain(
      m.audit_recovery_sessions_revoked({ actor: actorLabel(e.meta.actor), ticket: e.meta.ticket })
    ),
  "recovery.password_reset_sent": (e) =>
    plain(m.audit_recovery_reset_sent({ actor: actorLabel(e.meta.actor), ticket: e.meta.ticket })),
  "recovery.email_change_requested": (e) =>
    plain(m.audit_recovery_email_requested({ actor: actorLabel(e.meta.actor) })),
  "recovery.email_change_approved": (e) =>
    plain(m.audit_recovery_email_approved({ actor: actorLabel(e.meta.actor) })),
  "recovery.email_change_cancelled": (e) =>
    plain(m.audit_recovery_email_cancelled({ actor: actorLabel(e.meta.actor) })),
  "recovery.email_change_applied": (e) =>
    plain(m.audit_recovery_email_applied({ actor: actorLabel(e.meta.actor) })),
  "recovery.email_change_failed": () => plain(m.audit_recovery_email_failed()),
  "recovery.case_closed": (e) =>
    plain(m.audit_recovery_closed({ actor: actorLabel(e.meta.actor) })),
  // An entry recorded before the typed catalogue: its action is shown as written, and its
  // documents only raw (D2).
  legacy_unclassified: (e) => plain(m.audit_legacy({ action: e.recorded_action })),
};

function row(
  message: (p: { schema: string; table: string }) => string,
  e: EntryOf<"table_row.insert" | "table_row.update" | "table_row.delete">,
  ctx: Ctx
): Rendered {
  return {
    summary: message({ schema: e.meta.schema, table: e.meta.table }),
    href: link(ctx, "tables", e.meta.connection_id),
  };
}

/** The row's summary and link. An action newer than this build reads as its raw name. */
export function renderEntry(entry: AuditEntry, ctx: Ctx): Rendered {
  const render = (
    RENDERERS as unknown as Record<string, ((e: AuditEntry, c: Ctx) => Rendered) | undefined>
  )[entry.action];
  return render ? render(entry, ctx) : plain(m.audit_legacy({ action: String(entry.action) }));
}

/** Who acted, as the row shows it. */
export type Actor =
  | { kind: "system" }
  | { kind: "member"; name: string; avatarUrl: string | null }
  | { kind: "support"; label: string }
  | { kind: "unknown" };

/**
 * `actor_id: null` is the system or support staff (support and recovery rows name which in
 * `meta.actor`); an id not in the roster is someone who has left, shown as Unknown (D2).
 */
export function actorOf(entry: AuditEntry, members: readonly WorkspaceMemberItem[]): Actor {
  const meta = entry.meta as { actor?: unknown };
  if (
    (entry.action.startsWith("support.") || entry.action.startsWith("recovery.")) &&
    typeof meta.actor === "string"
  ) {
    return { kind: "support", label: actorLabel(meta.actor) };
  }
  if (entry.actor_id === null) return { kind: "system" };
  const found = members.find((member) => member.user_id === entry.actor_id);
  if (!found) return { kind: "unknown" };
  return {
    kind: "member",
    name: found.name ?? found.email ?? m.audit_unnamed(),
    avatarUrl: found.avatar_url ?? null,
  };
}

/** Rows written by or for Calyphant support: the "Support entries" view over loaded rows (D2). */
export const isSupportEntry = (entry: AuditEntry): boolean => entry.action.startsWith("support.");

/** Every action the schema lists, for the filter. */
export const AUDIT_ACTIONS = Object.keys(RENDERERS) as AuditAction[];
