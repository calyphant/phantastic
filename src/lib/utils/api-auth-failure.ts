// src/lib/utils/api-auth-failure.ts
import { readRefreshToken } from "./auth-cookies";
import { refreshAccountSession, refreshWorkspaceSession } from "./auth-session";
import { getActiveWorkspaceId } from "./auth-active-workspace";

/**
 * Default `onAuthFailure` installed by `createCalyphantApi` for any page that
 * does not supply its own handler. Recovers the session in place:
 *   1. refresh the account token (covers account-scope endpoints)
 *   2. if that fails and a workspace is being viewed, refresh that workspace's
 *      token (covers workspace-scope endpoints)
 *
 * Returns the new access token on success, or `null` when recovery is
 * impossible (no refresh token, or both refreshes failed). It does NOT
 * redirect — the refresh timer owns the logout-to-/login path, and the caller
 * keeps its own error handling for the unrecoverable case.
 */
export function createDefaultOnAuthFailure(): () => Promise<string | null> {
  return async () => {
    if (!readRefreshToken()) return null;

    const account = await refreshAccountSession();
    if (account.ok) return account.accessToken;

    const workspaceId = getActiveWorkspaceId();
    if (workspaceId) {
      const workspace = await refreshWorkspaceSession(workspaceId);
      if (workspace.ok) return workspace.accessToken;
    }

    return null;
  };
}
