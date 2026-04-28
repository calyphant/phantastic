/**
 * src/lib/states/auth.svelte.ts
 *
 * Authentication state — token lifecycle, decoded claims, refresh queue.
 *
 * The only state that's allowed to talk to auth.ts directly.
 * Everything else reads `authState.accessToken` for the bearer token.
 */

import type { TokenPair, UserTier } from "$lib/api/types.js";
// FIX: extracted to $lib/utils/jwt so other modules (hooks, guards) can decode
// claims without duplicating the logic.
import { decodeJwtClaims, isTokenExpired } from "$lib/utils/jwt.js";

// ─── State ────────────────────────────────────────────────────────────────────

type AuthUser = {
  id: string;
  email: string;
  tier: UserTier;
  is_superadmin: boolean;
};

export const authState = $state({
  accessToken: null as string | null,
  refreshToken: null as string | null,
  user: null as AuthUser | null,
});

// ─── Derived ──────────────────────────────────────────────────────────────────

/**
 * Returns whether the current session is authenticated.
 * This replaces the module-exported $derived which is not allowed.
 */
export function isAuthenticated(): boolean {
  return authState.accessToken !== null && authState.user !== null;
}

/**
 * Returns whether the current user is an admin.
 */
export function isAdmin(): boolean {
  return authState.user?.is_superadmin === true;
}

/**
 * Returns the current user's tier, defaulting to "explorer".
 */
export function currentTier(): UserTier {
  return authState.user?.tier ?? ("explorer" as UserTier);
}

/**
 * Returns whether the access token needs to be refreshed.
 */
export function tokenNeedsRefresh(): boolean {
  if (!authState.accessToken) return true;
  const claims = decodeJwtClaims(authState.accessToken);
  if (!claims) return true;
  return isTokenExpired(claims);
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export function setSession(tokens: TokenPair): void {
  const claims = decodeJwtClaims(tokens.access_token);
  authState.accessToken = tokens.access_token;
  authState.refreshToken = tokens.refresh_token;
  authState.user = claims
    ? {
        id: claims.sub,
        email: claims.email,
        tier: claims.tier,
        is_superadmin: claims.is_superadmin,
      }
    : null;
}

export function clearSession(): void {
  authState.accessToken = null;
  authState.refreshToken = null;
  authState.user = null;
}

// ─── Refresh queue ────────────────────────────────────────────────────────────
// A proper promise queue prevents multiple concurrent 401 handlers from all
// firing a refresh simultaneously. The first one runs; the rest wait on the
// same promise and get the result when it resolves.

let refreshPromise: Promise<string | null> | null = null;

/**
 * Exchange the refresh token for a new token pair.
 * Multiple concurrent callers share the same in-flight promise.
 * Returns the new access token, or null if refresh failed (session cleared).
 */
export function tryRefreshSession(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    if (!authState.refreshToken) {
      clearSession();
      return null;
    }
    try {
      const { auth } = await import("$lib/api/index.js");
      const result = await auth.refresh({ refresh_token: authState.refreshToken });
      if (result.ok) {
        setSession(result.data);
        return result.data.access_token;
      }
      clearSession();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}
