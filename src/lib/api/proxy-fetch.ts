import type { Scope } from "./scope";

async function codeOf(response: Response): Promise<string | null> {
  try {
    const body = (await response.clone().json()) as { code?: unknown };
    return typeof body.code === "string" ? body.code : null;
  } catch {
    return null;
  }
}

/** The code our proxy answers with once the session is over, so the browser can act on it. */
export const SESSION_ENDED = "session_ended";

/**
 * The code our proxy answers with when the token for the scope is missing or spent but the session
 * may still be refreshable. The proxy never refreshes on the browser's behalf: refresh tokens are
 * single-use, a replay revokes the whole session, and two proxy requests cannot see each other.
 */
export const REFRESH_REQUIRED = "token_refresh_required";

/**
 * The code our proxy answers with when a share-link guest session is no longer accepted (expired,
 * or the link was revoked). The account session, if there is one, is untouched.
 */
export const GUEST_SESSION_ENDED = "guest_session_ended";

/**
 * The code our proxy answers with when a staff member's view as another user has ended (the token
 * ran out or was refused). The page still shows that user, so the browser reloads its data; the
 * staff session itself is untouched.
 */
export const IMPERSONATION_ENDED = "impersonation_ended";

/** The code our proxy answers with for a workspace call while viewing as another user (403). */
export const IMPERSONATION_NO_WORKSPACE = "impersonation_no_workspace";

/**
 * The backend's code for a support session that is over (support.md). Our proxy answers with it
 * too when no support session is held, so the support screens handle one code.
 */
export const SUPPORT_SESSION_ENDED = "SUPPORT_SESSION_ENDED";

/**
 * The backend's code for a request refused on the caller's workspace role (teams.md, "Coded
 * 403s"). Every domain sends it, so a refusal can mean the role changed since the page loaded.
 */
export const INSUFFICIENT_ROLE = "INSUFFICIENT_ROLE";

const isCode = async (response: Response, code: string): Promise<boolean> =>
  response.status === 401 && (await codeOf(response)) === code;

export interface ProxyFetchHooks {
  /** The session is gone: drop account state, caches and timers. */
  onEnd: () => void;
  /** The view as another user ended: reload what the page shows, as the staff member. */
  onImpersonationEnd: () => void;
  /** A workspace call was refused on role: the role the page holds may be out of date. */
  onRoleRefused: (workspaceId: string) => void;
  /** Whether the browser knows the scope's token is good for a while yet. */
  isFresh: (scope: Scope) => boolean;
  /** Refresh the scope's token, one caller at a time across tabs. Resolves with our endpoint's response. */
  refresh: (scope: Scope) => Promise<Response>;
}

/**
 * `fetch` for calls through our token-attaching proxy.
 *
 * A token is refreshed before the call when it is close to expiry, and once more if the proxy
 * still asks for it. The request that follows a refresh is not a blind retry (C14): the proxy
 * refused the first one before it reached the backend, or the backend refused it for the token
 * alone, so nothing ran.
 */
export function createProxyFetch(hooks: ProxyFetchHooks) {
  return async function proxyFetch(input: Request, scope: Scope): Promise<Response> {
    // A failure here is not this call's answer: the call itself reports what is wrong.
    if (!hooks.isFresh(scope)) await hooks.refresh(scope).catch(() => undefined);

    // The Workers `Request` type that `clone()` returns here differs from the DOM one only in `cf`.
    const again = input.clone() as unknown as Request;
    let response = await fetch(input);
    if (await isCode(response, REFRESH_REQUIRED)) {
      const refreshed = await hooks.refresh(scope);
      // A refusal to refresh (session over, not a member) is the answer the caller needs.
      response = refreshed.ok ? await fetch(again) : refreshed;
    }
    if (await isCode(response, SESSION_ENDED)) hooks.onEnd();
    else if (await isCode(response, IMPERSONATION_ENDED)) hooks.onImpersonationEnd();
    else if (
      response.status === 403 &&
      scope.kind === "workspace" &&
      (await codeOf(response)) === INSUFFICIENT_ROLE
    ) {
      hooks.onRoleRefused(scope.workspaceId);
    }
    return response;
  };
}
