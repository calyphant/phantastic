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
} as const satisfies Record<string, () => string>;

export type NoticeCode = keyof typeof NOTICES;
