import { expiryCookie, type Scope } from "./scope";

/** Refresh when the browser cannot see at least this much life left in the token. */
const FRESH_SECONDS = 120;

const LOCK = "caly-session-refresh";

let queue: Promise<unknown> = Promise.resolve();

/**
 * Run one refresh at a time. The Web Locks API holds that across every tab of this origin, which
 * is the point: the refresh token is single-use, shared by all tabs through the cookie, and a
 * replay revokes the session. Where the API is missing, calls from this page still queue.
 */
function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(LOCK, run);
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

/** Seconds until the scope's access token expires, as far as the browser can tell. 0 when unknown. */
export function secondsLeft(scope: Scope, cookies = globalThis.document?.cookie ?? ""): number {
  const name = expiryCookie(scope);
  for (const part of cookies.split(";")) {
    const [key, value] = part.trim().split("=");
    if (key === name) {
      const expires = Number(value);
      return Number.isFinite(expires) ? Math.max(0, expires - Date.now() / 1000) : 0;
    }
  }
  return 0;
}

export const isFresh = (scope: Scope): boolean => secondsLeft(scope) > FRESH_SECONDS;

/**
 * Ask our server for a usable token for the scope. The server answers 204 without refreshing when
 * another tab already did, which is why every caller can simply ask while holding the lock.
 */
export function refreshSession(scope: Scope): Promise<Response> {
  return exclusive(() =>
    fetch("/api/session/refresh", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(scope.kind === "workspace" ? { workspace_id: scope.workspaceId } : {}),
    })
  );
}
