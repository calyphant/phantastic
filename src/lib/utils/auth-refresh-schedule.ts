// src/lib/utils/auth-refresh-schedule.ts
import { decodeJwtClaims } from "./jwt";

export const REFRESH_MARGIN = 0.8;
export const MIN_REFRESH_MS = 10_000;

/**
 * Milliseconds until the given raw JWT expires. Returns:
 *  - null  if no token / unreadable / no `exp`
 *  - 0     if already expired
 *  - >0    remaining lifetime in ms
 */
export function tokenExpiresInMs(rawToken: string | null): number | null {
  if (!rawToken) return null;
  const claims = decodeJwtClaims(rawToken);
  if (!claims?.exp || typeof claims.exp !== "number") return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const remainingSec = claims.exp - nowSec;
  if (remainingSec <= 0) return 0;
  return remainingSec * 1000;
}

export type RefreshScope = "account" | "workspace";

export interface RefreshSchedule {
  scope: RefreshScope | null;
  delayMs: number;
}

/**
 * Picks which token to refresh next based on whichever expires soonest, so the
 * proactive timer keeps BOTH the account token and the active workspace token
 * fresh (previously it only watched the workspace token).
 */
export function planTokenRefresh(
  accountToken: string | null,
  workspaceToken: string | null
): RefreshSchedule {
  const candidates: { scope: RefreshScope; ms: number }[] = [];

  const accountMs = tokenExpiresInMs(accountToken);
  const workspaceMs = tokenExpiresInMs(workspaceToken);
  if (accountMs !== null) candidates.push({ scope: "account", ms: accountMs });
  if (workspaceMs !== null) candidates.push({ scope: "workspace", ms: workspaceMs });

  if (candidates.length === 0) {
    return { scope: null, delayMs: Number.POSITIVE_INFINITY };
  }

  candidates.sort((a, b) => a.ms - b.ms);
  const earliest = candidates[0];

  if (earliest.ms <= 0) return { scope: earliest.scope, delayMs: 0 };
  return {
    scope: earliest.scope,
    delayMs: Math.max(earliest.ms * REFRESH_MARGIN, MIN_REFRESH_MS),
  };
}
