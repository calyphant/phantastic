// src/lib/utils/api-auth-failure.ts
import { readRefreshToken } from "./auth-cookies";
import { refreshAccountSession, refreshWorkspaceSession } from "./auth-session";
import { getActiveWorkspaceId } from "./auth-active-workspace";

/**
 * Default `onAuthFailure` installed by `createCalyphantApi` for any page that
 * does not supply its own handler. Recovers the session in place.
 *
 * When a workspace is being viewed, the workspace token is refreshed FIRST:
 * workspace-scoped endpoints (connections, schema, migrations, …) require the
 * workspace cookie, and an account-token refresh would succeed yet leave the
 * retry sending the same stale workspace token — a persistent 401 that only a
 * full re-entry via /workspaces healed. Account endpoints fall back to the
 * account refresh below.
 *
 * Returns the new access token on success, or `null` when recovery is
 * impossible (no refresh token, or both refreshes failed). It does NOT
 * redirect — the refresh timer owns the logout-to-/login path, and the caller
 * keeps its own error handling for the unrecoverable case.
 */
export function createDefaultOnAuthFailure(): () => Promise<string | null> {
  return async () => {
    if (!readRefreshToken()) return null;

    const workspaceId = getActiveWorkspaceId();
    if (workspaceId) {
      const workspace = await refreshWorkspaceSession(workspaceId);
      if (workspace.ok) return workspace.accessToken;
    }

    const account = await refreshAccountSession();
    if (account.ok) return account.accessToken;

    return null;
  };
}
