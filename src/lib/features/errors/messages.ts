import { m } from "#paraglide/messages.js";

/**
 * An area's code-to-message map (`src/lib/features/<area>/messages.ts`). Keys are the backend's
 * `code` values; a code with no entry falls back to the common map, then to the answer's kind, so
 * a raw code never reaches the screen (F4).
 */
export type AreaMessages = Readonly<Partial<Record<string, () => string>>>;

/** Codes that more than one domain sends, worded once. */
export const COMMON_MESSAGES: AreaMessages = {
  network_error: m.error_network,
  READ_ONLY_CONNECTION: m.error_read_only_connection,
  IMPERSONATION_READ_ONLY: m.error_impersonation_read_only,
  INSUFFICIENT_ROLE: m.error_insufficient_role,
  INSUFFICIENT_PRIVILEGES: m.error_insufficient_privileges,
  SHARE_GUEST_FORBIDDEN: m.error_share_guest_forbidden,
  ENTITLEMENT_EXCEEDED: m.error_entitlement_exceeded,
  APPLY_LOCK_CONTENTION: m.error_apply_lock_contention,
  CONNECTION_NOT_FOUND: m.error_connection_not_found,
};
