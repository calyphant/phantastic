import type { Cookies } from "@sveltejs/kit";
import { dev } from "$app/env";
import { jwtDecode } from "jwt-decode";
import {
  ACCOUNT,
  REFRESH_REQUIRED,
  SESSION_ENDED,
  apiBase,
  createApiClient,
  expiryCookie,
  getMe,
  isApiError,
  logout as apiLogout,
  refresh as apiRefresh,
  scopeKey,
  workspace,
  type Client,
  type Scope,
  type TokenResponse,
  type UserResponse,
} from "#lib/api/index.ts";
import { classifyAuthFailure, endsSession } from "./auth-failure.ts";

export const COOKIES = {
  /** Account-scoped access token. */
  account: "caly_account_access",
  refresh: "caly_refresh",
} as const;

const WORKSPACE_PREFIX = "caly_ws_";
/** Every cookie this module owns starts with this, which is how sign-out finds them all. */
const OWN_PREFIX = "caly_";

/**
 * One access-token cookie per workspace. A single shared cookie made two tabs on two workspaces
 * swap it on every request, and each swap spends the single-use refresh token.
 */
export const workspaceCookie = (workspaceId: string): string => `${WORKSPACE_PREFIX}${workspaceId}`;

const accessCookie = (scope: Scope): string =>
  scope.kind === "account" ? COOKIES.account : workspaceCookie(scope.workspaceId);

/** Cookies ride on every request, so only the most recently minted workspace tokens are kept. */
const MAX_WORKSPACE_TOKENS = 5;

// The schema carries no lifetimes. The access cookie follows the token's own `exp`; the refresh
// cookie only has to outlive it, and the backend revokes the token itself when it is done.
const REFRESH_COOKIE_SECONDS = 30 * 24 * 60 * 60;
const FALLBACK_ACCESS_SECONDS = 15 * 60;
/** A token with less life than this is not sent: the backend may see it expire on arrival. */
const MIN_USABLE_SECONDS = 10;
/**
 * How far ahead the browser's own refresh call renews a token. It must exceed the browser's
 * threshold in `session-refresh.ts` (120s), or the browser would ask and be told nothing is due.
 */
const RENEW_AHEAD_SECONDS = 150;

interface Claims {
  exp?: number;
  workspace_id?: string | null;
}

function claims(token: string): Claims {
  try {
    return jwtDecode<Claims>(token);
  } catch {
    return {};
  }
}

const secondsLeft = (token: string): number => {
  const { exp } = claims(token);
  return exp === undefined ? 0 : exp - Date.now() / 1000;
};

const cookieOptions = (maxAge: number, httpOnly = true) => ({
  path: "/",
  httpOnly,
  secure: !dev,
  sameSite: "lax" as const,
  maxAge: Math.max(1, Math.floor(maxAge)),
});

/** What the browser wrappers act on: the same envelope the backend uses, with our own code. */
const unauthorized = (code: string, error: string): Response =>
  Response.json({ code, error, detail: null, request_id: null }, { status: 401 });
const sessionEnded = () => unauthorized(SESSION_ENDED, "Session ended");
const refreshRequired = () => unauthorized(REFRESH_REQUIRED, "Token refresh required");

/**
 * How a request for a usable token ended. `forbidden` is about the workspace (not a member), not
 * the session; `unavailable` is a failure that says nothing about either.
 */
export type TokenOutcome = "ok" | "ended" | "forbidden" | "unavailable";

type Refreshed = { token: string } | { failure: Exclude<TokenOutcome, "ok"> };

/**
 * `refresh`: this request may spend the refresh token (a page's server `load`).
 * `defer`: it may not, and answers `token_refresh_required` instead (the browser's proxy, where
 * parallel requests cannot see each other and the browser refreshes under one lock).
 */
export type TokenMode = "refresh" | "defer";

/**
 * One per request. Holds the person's tokens (read from httpOnly cookies, never exposed to the
 * browser) and applies the refresh rules from `.agents/skills/auth-session`:
 *
 * - a call carries the token its scope needs (C5), and a workspace token is only ever sent to the
 *   workspace it was minted for;
 * - on `Token has expired.` refresh once and retry with the token the refresh minted, never one
 *   re-read from the cookies (the archived `auth-retry-refreshes-wrong-token-scope` bug);
 * - refreshes run one at a time, because a refresh may rotate the refresh token, and parallel
 *   callers for the same scope share one (C14). That holds inside one request only, so the proxy
 *   never refreshes (`defer`): the browser does, under a lock shared by its tabs;
 * - a revoked token, or any 401 from the refresh route, clears every cookie and ends the session.
 */
export class Session {
  #cookies: Cookies;
  #fetch: typeof fetch;
  #queue: Promise<unknown> = Promise.resolve();
  #inflight = new Map<string, Promise<Refreshed>>();
  #clients = new Map<string, Client>();
  #user: Promise<UserResponse | null> | null = null;
  #ended = false;

  constructor(cookies: Cookies, fetchFn: typeof fetch) {
    this.#cookies = cookies;
    this.#fetch = fetchFn;
  }

  /** Store a sign-in. A new account token starts with no workspace chosen. */
  storeLogin(tokens: TokenResponse): void {
    for (const { name } of this.#cookies.getAll()) {
      if (name.startsWith(WORKSPACE_PREFIX))
        this.#drop(workspace(name.slice(WORKSPACE_PREFIX.length)));
    }
    this.#store(ACCOUNT, tokens);
    this.#ended = false;
    this.#user = null;
  }

  #store(scope: Scope, tokens: TokenResponse): void {
    const life = secondsLeft(tokens.access_token) || FALLBACK_ACCESS_SECONDS;
    this.#cookies.set(accessCookie(scope), tokens.access_token, cookieOptions(life));
    // Readable by the browser on purpose: it holds a time, not a token (see `expiryCookie`).
    this.#cookies.set(
      expiryCookie(scope),
      String(Math.floor(Date.now() / 1000 + life)),
      cookieOptions(life, false)
    );
    this.#cookies.set(COOKIES.refresh, tokens.refresh_token, cookieOptions(REFRESH_COOKIE_SECONDS));
    if (scope.kind === "workspace") this.#trimWorkspaceTokens(scope.workspaceId);
  }

  #trimWorkspaceTokens(keep: string): void {
    const others = this.#cookies
      .getAll()
      .filter(({ name }) => name.startsWith(WORKSPACE_PREFIX) && name !== workspaceCookie(keep))
      .map(({ name, value }) => ({
        id: name.slice(WORKSPACE_PREFIX.length),
        left: secondsLeft(value),
      }))
      .sort((a, b) => b.left - a.left);
    for (const { id } of others.slice(MAX_WORKSPACE_TOKENS - 1)) this.#drop(workspace(id));
  }

  /** Forget one scope's access token, for example after the backend called it expired. */
  #drop(scope: Scope): void {
    this.#cookies.delete(accessCookie(scope), { path: "/" });
    this.#cookies.delete(expiryCookie(scope), { path: "/" });
  }

  #clear(): void {
    for (const { name } of this.#cookies.getAll()) {
      if (name.startsWith(OWN_PREFIX)) this.#cookies.delete(name, { path: "/" });
    }
    this.#ended = true;
    this.#user = null;
  }

  /** The stored token for the scope when it has at least `minSeconds` left. Never refreshes. */
  #peek(scope: Scope, minSeconds = MIN_USABLE_SECONDS): string | null {
    const token = this.#cookies.get(accessCookie(scope));
    if (!token || secondsLeft(token) <= minSeconds) return null;
    // A workspace token is only ever sent to the workspace it was minted for (C5).
    if (scope.kind === "workspace" && claims(token).workspace_id !== scope.workspaceId) return null;
    return token;
  }

  /** A usable access token for the scope, refreshing first when it is missing or about to expire. */
  async accessToken(scope: Scope): Promise<string | null> {
    const token = this.#peek(scope);
    if (token) return token;
    if (!this.#cookies.get(COOKIES.refresh)) return null;
    const refreshed = await this.#refresh(scope);
    return "token" in refreshed ? refreshed.token : null;
  }

  /**
   * Make sure the scope has a token with plenty of life left, and say how that went. This is the
   * browser's refresh call: when another tab renewed the token a moment ago, nothing is spent.
   */
  async ensure(scope: Scope): Promise<TokenOutcome> {
    if (this.#peek(scope, RENEW_AHEAD_SECONDS)) return "ok";
    if (!this.#cookies.get(COOKIES.refresh)) return "ended";
    const refreshed = await this.#refresh(scope);
    return "token" in refreshed ? "ok" : refreshed.failure;
  }

  #refresh(scope: Scope): Promise<Refreshed> {
    const key = scopeKey(scope);
    const existing = this.#inflight.get(key);
    if (existing) return existing;
    const run = this.#queue.then(() => this.#doRefresh(scope));
    this.#queue = run.catch(() => undefined);
    const shared = run.finally(() => this.#inflight.delete(key));
    this.#inflight.set(key, shared);
    return shared;
  }

  async #doRefresh(scope: Scope): Promise<Refreshed> {
    // Read after any earlier refresh in the queue finished: it may have rotated this token.
    const refreshToken = this.#cookies.get(COOKIES.refresh);
    if (!refreshToken) return { failure: "ended" };
    try {
      const tokens = await apiRefresh(
        createApiClient({ baseUrl: apiBase(), fetch: this.#fetch }),
        refreshToken,
        scope.kind === "workspace" ? scope.workspaceId : undefined
      );
      this.#store(scope, tokens);
      return { token: tokens.access_token };
    } catch (error) {
      if (!isApiError(error)) return { failure: "unavailable" };
      // Every 401 from the refresh route means this refresh token is spent (expired, replayed,
      // revoked, account gone), so keeping the cookies would only retry a dead token (C6). A 403
      // is about the workspace, not the session, and leaves it alone.
      if (error.status === 401) {
        this.#clear();
        return { failure: "ended" };
      }
      return { failure: error.status === 403 ? "forbidden" : "unavailable" };
    }
  }

  /** `fetch` for a scope: adds the bearer token, and on a 401 acts on what the backend said. */
  fetchFor(scope: Scope, mode: TokenMode = "refresh"): typeof fetch {
    return async (input, init) => {
      const request = new Request(input, init);
      // Only a request that may refresh is ever sent twice.
      const retry = mode === "refresh" ? (request.clone() as unknown as typeof request) : null;
      const send = (req: Request, token: string | null) => {
        if (token) req.headers.set("Authorization", `Bearer ${token}`);
        // The Workers `Request` type and the DOM one differ only in `cf` metadata.
        return this.#fetch(req as unknown as Parameters<typeof fetch>[0]);
      };

      const token = mode === "refresh" ? await this.accessToken(scope) : this.#peek(scope);
      if (!token && mode === "defer") {
        return this.#cookies.get(COOKIES.refresh) ? refreshRequired() : sessionEnded();
      }

      const response = await send(request, token);
      if (response.status !== 401) return response;
      if (this.#ended) return sessionEnded();

      const failure = classifyAuthFailure(
        await response
          .clone()
          .json()
          .catch(() => null)
      );
      if (endsSession(failure)) {
        this.#clear();
        return sessionEnded();
      }
      const refreshable =
        failure === "expired" || (failure === "workspace_revoked" && scope.kind === "workspace");
      if (!refreshable) return response;

      if (!retry) {
        // The backend has just called this token dead, whatever its `exp` says. Dropping it makes
        // the browser's refresh call mint a new one instead of finding this one still "fresh".
        this.#drop(scope);
        return refreshRequired();
      }
      const refreshed = await this.#refresh(scope);
      if ("token" in refreshed) return send(retry, refreshed.token);
      // A refresh refused with 401 has already ended the session. Any other failure (no longer a
      // member, backend down) leaves the session alone and the original answer stands.
      return this.#ended ? sessionEnded() : response;
    };
  }

  /** The API client for signed-in calls from server code. */
  client(scope: Scope = ACCOUNT): Client {
    const key = scopeKey(scope);
    let client = this.#clients.get(key);
    if (!client) {
      client = createApiClient({ baseUrl: apiBase(), fetch: this.fetchFor(scope) });
      this.#clients.set(key, client);
    }
    return client;
  }

  workspaceClient(workspaceId: string): Client {
    return this.client(workspace(workspaceId));
  }

  /** `GET /users/me`, or `null` when signed out. Memoised for the request. */
  user(): Promise<UserResponse | null> {
    this.#user ??= this.#loadUser();
    return this.#user;
  }

  async #loadUser(): Promise<UserResponse | null> {
    if (!this.#cookies.get(COOKIES.account) && !this.#cookies.get(COOKIES.refresh)) return null;
    try {
      return await getMe(this.client());
    } catch {
      // A page must still render when this call fails, so treat any failure as signed out for this
      // render. Cookies stay as they are: only a revoked token clears them.
      return null;
    }
  }

  /** Sign out: the API call may fail, the cookies go regardless. */
  async signOut(): Promise<void> {
    try {
      // `POST /auth/logout` needs the account token. Without it the backend answers 401 and the
      // refresh token stays usable by anyone who copied it (C5).
      const access = await this.accessToken(ACCOUNT);
      // Read after the token lookup: a refresh there rotates the refresh token.
      const refreshToken = this.#cookies.get(COOKIES.refresh);
      if (access && refreshToken) {
        const authorized: typeof fetch = (input, init) => {
          const request = new Request(input, init);
          request.headers.set("Authorization", `Bearer ${access}`);
          return this.#fetch(request as unknown as Parameters<typeof fetch>[0]);
        };
        await apiLogout(createApiClient({ baseUrl: apiBase(), fetch: authorized }), refreshToken);
      }
    } catch {
      // A failed call must not keep the person signed in locally.
    } finally {
      this.#clear();
    }
  }
}
