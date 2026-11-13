// src/lib/utils/auth-failure.ts
/**
 * Decides whether an API response represents a recoverable auth/session failure
 * that a token refresh can plausibly fix. Used by the ApiClient to trigger an
 * in-place refresh + retry so the user is not bounced to /login for transient
 * token expiry.
 *
 * Scope:
 *  - 401 (any) covers token_expired / token_revoked / auth_missing / api-key
 *    problems. A refresh either succeeds (expired) or fails fast (revoked), in
 *    which case the caller's normal error path runs.
 *  - 403 is only treated as recoverable for the explicit account-scope case
 *    ("Interactive account access token required for ..."). Other 403s
 *    (workspace_forbidden, share_guest_forbidden, keep-alive, rate limits) are
 *    real permission/state errors and must NOT trigger a refresh loop.
 */
export function isAuthFailureStatus(status: number, message: string | null | undefined): boolean {
  if (status === 401) return true;
  if (status === 403 && /interactive account access token required/i.test(message ?? "")) {
    return true;
  }
  return false;
}
