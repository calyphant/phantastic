/**
 * What a 401 means, read from the backend's own words. The strings come from the auth table in
 * `.agents/skills/auth-session/SKILL.md`; when the backend gains stable `code` values for these,
 * match on those here and nowhere else (C6).
 */
export type AuthFailure =
  | "expired" // refresh once
  | "revoked" // clear tokens, sign in again, no refresh
  | "workspace_revoked" // refresh with the same workspace_id; if that fails, sign in again
  | "refresh_revoked" // sign in again
  | "other";

const KNOWN: ReadonlyMap<string, AuthFailure> = new Map([
  ["token has expired.", "expired"],
  ["token has been revoked.", "revoked"],
  ["workspace token has been revoked.", "workspace_revoked"],
  ["refresh token has been revoked.", "refresh_revoked"],
]);

export function classifyAuthFailure(body: unknown): AuthFailure {
  if (typeof body !== "object" || body === null) return "other";
  const { detail, error } = body as { detail?: unknown; error?: unknown };
  for (const text of [detail, error]) {
    if (typeof text === "string") {
      const found = KNOWN.get(text.trim().toLowerCase());
      if (found) return found;
    }
  }
  return "other";
}

/** True when nothing but a new sign in helps. */
export const endsSession = (failure: AuthFailure): boolean =>
  failure === "revoked" || failure === "refresh_revoked";
