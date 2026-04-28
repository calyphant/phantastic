/**
 * src/lib/utils/jwt.ts
 *
 * Lightweight client-side JWT claim decoder.
 *
 * This is NOT a signature verifier — it simply base64-decodes the payload
 * so the UI can read claims (user id, tier, expiry) without a library.
 * The server always re-validates the token on every request.
 *
 * Usage:
 *   import { decodeJwtClaims, isTokenExpired } from '$lib/utils/jwt';
 *
 *   const claims = decodeJwtClaims(accessToken);
 *   if (!claims || isTokenExpired(claims)) {
 *     // redirect to login or trigger refresh
 *   }
 */

import type { AccessTokenClaims } from "$lib/api/types.js";

/**
 * Decode the payload of a JWT without verifying its signature.
 * Returns null if the token is malformed or the payload is not valid JSON.
 */
export function decodeJwtClaims(token: string): AccessTokenClaims | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const decoded = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(decoded) as AccessTokenClaims;
  } catch {
    return null;
  }
}

/**
 * Returns true when the token is within 30 seconds of expiry or already expired.
 * Use this to decide whether to proactively refresh before making an API call.
 */
export function isTokenExpired(claims: AccessTokenClaims): boolean {
  return Date.now() / 1000 > claims.exp - 30;
}

/**
 * Returns true when the token is fully expired (past exp with no buffer).
 * Use this to decide whether to clear the session entirely rather than retry.
 */
export function isTokenHardExpired(claims: AccessTokenClaims): boolean {
  return Date.now() / 1000 > claims.exp;
}
