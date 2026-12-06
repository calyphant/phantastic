import { m } from "#paraglide/messages.js";

/**
 * Notices shown once after the console moves the person somewhere they did not ask to go. Only a
 * code travels (never free text), so nothing a URL or cookie carries can put words on screen.
 */
export const NOTICES = {
  workspace_deleted: m.notice_workspace_deleted,
  removed_from_workspace: m.notice_removed_from_workspace,
  share_link_revoked: m.notice_share_link_revoked,
  workspace_access_ended: m.notice_workspace_access_ended,
  workspace_unavailable: m.notice_workspace_unavailable,
  workspace_closed_while_viewing: m.notice_workspace_closed_while_viewing,
  connection_not_found: m.notice_connection_not_found,
  connection_create_refused: m.notice_connection_create_refused,
  connection_limit_reached: m.notice_connection_limit_reached,
  connection_deleted: m.notice_connection_deleted,
  table_not_found: m.notice_table_not_found,
  export_failed: m.notice_export_failed,
  export_rate_limited: m.notice_export_rate_limited,
  schema_export_failed: m.notice_schema_export_failed,
} as const satisfies Record<string, () => string>;

export type NoticeCode = keyof typeof NOTICES;
