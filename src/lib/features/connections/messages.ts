import { isApiError, type ConnectionErrorResponse } from "#lib/api/index.ts";
import type { AreaMessages } from "#lib/features/errors/messages.ts";
import { errorText, presentError, type PresentOptions } from "#lib/features/errors/present.ts";
import { m } from "#paraglide/messages.js";

// The connection routes' coded answers (task 6, D2, D18). The map covers the closed `code` enum of
// `ConnectionErrorResponse`, so a code added to `openapi.json` fails `pnpm check` until it is
// worded. The console branches on `code` only; `detail.message` is shown as the reason for the
// codes that carry one, never parsed.

type Code = ConnectionErrorResponse["code"];

const CODES = {
  CONNECTION_NOT_FOUND: m.conn_error_not_found,
  CONNECTION_CONFLICT: m.conn_error_conflict,
  CA_BUNDLE_TOO_LARGE: m.conn_error_ca_too_large,
  SSL_MODE_UNSPECIFIED: m.conn_error_ssl_unspecified,
  SSL_MODE_INVALID_ACKNOWLEDGMENT: m.conn_error_ssl_ack,
  SSL_MODE_SWITCH_REFUSED: m.conn_error_ssl_switch_refused,
  WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED: m.conn_error_policy_verify_full,
  WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED: m.conn_error_policy_pinning,
  CA_BUNDLE_INVALID_PEM: m.conn_error_ca_invalid,
  CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE: m.conn_error_ca_needs_verify,
  CA_BUNDLE_REJECTED: m.conn_error_ca_rejected,
  CA_BUNDLE_REMOVAL_REFUSED: m.conn_error_ca_removal_refused,
  CONNECTION_TEST_FAILED: m.conn_error_test_failed,
  CONNECTION_UPDATE_INVALID: m.conn_error_update_invalid,
  CONNECTION_URL_REJECTED: m.conn_error_url_rejected,
  CONNECTION_URL_IDENTITY_MISMATCH: m.conn_error_identity_mismatch,
  CONNECTION_UNREACHABLE: m.conn_error_unreachable,
} satisfies Record<Code, () => string>;

export const connectionMessages: AreaMessages = {
  ...CODES,
  ENTITLEMENT_EXCEEDED: m.conn_error_keep_alive_plan,
  SHARE_GUEST_FORBIDDEN: m.conn_error_guest,
};

/** The codes whose `detail.message` says why: the TLS or handshake reason from the server. */
const WITH_REASON: ReadonlySet<Code> = new Set([
  "CONNECTION_TEST_FAILED",
  "SSL_MODE_SWITCH_REFUSED",
  "CA_BUNDLE_REJECTED",
  "CA_BUNDLE_REMOVAL_REFUSED",
  "CONNECTION_UPDATE_INVALID",
]);

/** The codes that mean a bug or a broken record: reported, never retried (D2, D4). */
const REPORTED: ReadonlySet<Code> = new Set([
  "CONNECTION_URL_IDENTITY_MISMATCH",
  "CA_BUNDLE_REQUIRES_VERIFYING_SSLMODE",
  "SSL_MODE_INVALID_ACKNOWLEDGMENT",
]);

/** The documented code a failure carries, or `null` for anything else. */
export function connectionCode(error: unknown): Code | null {
  if (!isApiError(error)) return null;
  return Object.hasOwn(CODES, error.code) ? (error.code as Code) : null;
}

/** `detail.message` for a reason-bearing code, trimmed; `null` otherwise. */
export function connectionReason(error: unknown): string | null {
  const code = connectionCode(error);
  if (!code || !WITH_REASON.has(code) || !isApiError(error)) return null;
  const detail = error.detail;
  if (typeof detail !== "object" || detail === null || Array.isArray(detail)) return null;
  const message = (detail as Record<string, unknown>).message;
  return typeof message === "string" && message.trim() ? message.trim() : null;
}

/** Whether the failure is one to report rather than act on. */
export const isReported = (error: unknown): boolean => {
  const code = connectionCode(error);
  return code !== null && REPORTED.has(code);
};

/**
 * The undeclared `500` of a host that is invalid or blocked for SSRF (D18): no code the schema
 * names. It is about the URL, so the form shows it on the URL field.
 */
export const isBlockedHost = (error: unknown): boolean =>
  isApiError(error) &&
  ((error.status === 500 && connectionCode(error) === null) ||
    error.code === "CONNECTION_URL_REJECTED");

/**
 * One line for a failed connection call: the code's words, with the server's reason after them
 * where the code carries one, else the common presentation (F4).
 */
export function connectionErrorText(
  error: unknown,
  options: PresentOptions = { operation: "mutation" }
): string {
  const code = connectionCode(error);
  if (isBlockedHost(error)) return m.conn_error_url_rejected();
  if (code) {
    const message = CODES[code]();
    const reason = connectionReason(error);
    return reason ? m.conn_error_reason({ message, reason }) : message;
  }
  return errorText(presentError(error, connectionMessages, options));
}
