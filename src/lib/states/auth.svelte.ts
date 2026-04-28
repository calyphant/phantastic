/**
 * src/lib/states/auth.svelte.ts
 *
 * Authentication state — token lifecycle, decoded claims, auto-refresh.
 *
 * Responsibilities:
 *   - Hold the token pair from login/register/refresh
 *   - Decode JWT claims client-side (no round-trip for basic user info)
 *   - Expose isExpired() so transport.ts can refresh before a call fails
 *   - Provide setSession() / clearSession() for login and logout flows
 *
 * SvelteKit SSR:
 *   The server-side session comes from cookies via +layout.server.ts.
 *   On hydration, the client layout calls setSession() to populate this state.
 *   From that point, all API calls read the token from here.
 */

import type { TokenPair, AccessTokenClaims, UserTier } from "$lib/api/types.js";

// ─── JWT decode (no verification — server already verified) ──────────────────

function decodeJwtClaims(token: string): AccessTokenClaims | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const decoded = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(decoded) as AccessTokenClaims;
  } catch {
    return null;
  }
}

function isTokenExpired(claims: AccessTokenClaims): boolean {
  // Add 30s buffer to refresh before the actual expiry
  return Date.now() / 1000 > claims.exp - 30;
}

// ─── State ────────────────────────────────────────────────────────────────────

type AuthUser = {
  id: string;
  email: string;
  tier: UserTier;
  is_superadmin: boolean;
};

export const authState = $state({
  /** The raw JWT access token. Pass to API calls as { token }. */
  accessToken: null as string | null,
  /** Stored for the refresh flow. Never passed to API calls directly. */
  refreshToken: null as string | null,
  /** Decoded claims — available synchronously without an API call. */
  user: null as AuthUser | null,
  /** True while a token refresh is in flight (prevents concurrent refreshes). */
  isRefreshing: false,
});

// ─── Derived ──────────────────────────────────────────────────────────────────

export const isAuthenticated = $derived(
  authState.accessToken !== null && authState.user !== null
);

export const isAdmin = $derived(
  authState.user?.is_superadmin === true
);

export const currentTier = $derived(
  authState.user?.tier ?? "explorer" as UserTier
);

/** True if the access token is expired or missing. */
export const tokenNeedsRefresh = $derived((): boolean => {
  if (!authState.accessToken) return true;
  const claims = decodeJwtClaims(authState.accessToken);
  if (!claims) return true;
  return isTokenExpired(claims);
});

// ─── Actions ──────────────────────────────────────────────────────────────────

export function setSession(tokens: TokenPair): void {
  const claims = decodeJwtClaims(tokens.access_token);
  authState.accessToken = tokens.access_token;
  authState.refreshToken = tokens.refresh_token;
  authState.user = claims
    ? { id: claims.sub, email: claims.email, tier: claims.tier, is_superadmin: claims.is_superadmin }
    : null;
}

export function clearSession(): void {
  authState.accessToken = null;
  authState.refreshToken = null;
  authState.user = null;
}

/**
 * Called by transport.ts when a 401 is received.
 * Returns the new access token, or null if refresh failed.
 */
export async function tryRefreshSession(): Promise<string | null> {
  if (authState.isRefreshing) {
    // Another call is already refreshing — wait a tick and return current token
    await new Promise((r) => setTimeout(r, 100));
    return authState.accessToken;
  }
  if (!authState.refreshToken) return null;

  authState.isRefreshing = true;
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
    authState.isRefreshing = false;
  }
}