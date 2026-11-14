import type { Cookies } from "@sveltejs/kit";
import { dev } from "$app/env";
import { jwtDecode } from "jwt-decode";
import {
  ACCOUNT,
  apiBase,
  createApiClient,
  getMe,
  isApiError,
  logout as apiLogout,
  refresh as apiRefresh,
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
  /** Access token for the one workspace the browser is working in. */
  workspace: "caly_access",
  refresh: "caly_refresh",
} as const;

// The schema carries no lifetimes. The access cookie follows the token's own `exp`; the refresh
// cookie only has to outlive it, and the backend revokes the token itself when it is done.
const REFRESH_COOKIE_SECONDS = 30 * 24 * 60 * 60;
const FALLBACK_ACCESS_SECONDS = 15 * 60;
/** Refresh when this few seconds remain, so a long request is never cut off halfway. */
const REFRESH_AHEAD_SECONDS = 60;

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

const cookieOptions = (maxAge: number) => ({
  path: "/",
  httpOnly: true,
  secure: !dev,
  sameSite: "lax" as const,
  maxAge: Math.max(1, Math.floor(maxAge)),
});

/** What the browser wrappers act on: the same envelope the backend uses, with our own code. */
function sessionEnded(): Response {
  return Response.json(
    { code: "session_ended", error: "Session ended", detail: null, request_id: null },
    { status: 401 }
  );
}

const keyOf = (scope: Scope): string => (scope.kind === "account" ? "account" : scope.workspaceId);

/**
 * One per request. Holds the person's tokens (read from httpOnly cookies, never exposed to the
 * browser) and applies the refresh rules from `.agents/skills/auth-session`:
 *
 * - a call carries the token its scope needs (C5), and a workspace token is only ever sent to the
 *   workspace it was minted for;
 * - on `Token has expired.` refresh once and retry with the token the refresh minted, never one
 *   re-read from the cookies (the archived `auth-retry-refreshes-wrong-token-scope` bug);
 * - refreshes run one at a time, because a refresh may rotate the refresh token, and parallel
 *   callers for the same scope share one (C14);
 * - a revoked token, or any 401 from the refresh route, clears every cookie and ends the session.
 */
export class Session {
  #cookies: Cookies;
  #fetch: typeof fetch;
  #queue: Promise<unknown> = Promise.resolve();
  #inflight = new Map<string, Promise<string | null>>();
  #clients = new Map<string, Client>();
  #user: Promise<UserResponse | null> | null = null;
  #ended = false;

  constructor(cookies: Cookies, fetchFn: typeof fetch) {
    this.#cookies = cookies;
    this.#fetch = fetchFn;
  }

  /** Store a sign-in. A new account token starts with no workspace chosen. */
  storeLogin(tokens: TokenResponse): void {
    this.#cookies.delete(COOKIES.workspace, { path: "/" });
    this.#storeAccount(tokens);
    this.#ended = false;
    this.#user = null;
  }

  #storeAccount(tokens: TokenResponse): void {
    this.#cookies.set(
      COOKIES.account,
      tokens.access_token,
      cookieOptions(secondsLeft(tokens.access_token) || FALLBACK_ACCESS_SECONDS)
    );
    this.#storeRefresh(tokens);
  }

  #storeRefresh(tokens: TokenResponse): void {
    this.#cookies.set(COOKIES.refresh, tokens.refresh_token, cookieOptions(REFRESH_COOKIE_SECONDS));
  }

  #clear(): void {
    for (const name of Object.values(COOKIES)) this.#cookies.delete(name, { path: "/" });
    this.#ended = true;
    this.#user = null;
  }

  /** A usable access token for the scope, refreshing first when it is missing, wrong or about to expire. */
  async accessToken(scope: Scope): Promise<string | null> {
    const token = this.#cookies.get(scope.kind === "account" ? COOKIES.account : COOKIES.workspace);
    const fits =
      token &&
      secondsLeft(token) > REFRESH_AHEAD_SECONDS &&
      (scope.kind === "account" || claims(token).workspace_id === scope.workspaceId);
    if (fits) return token;
    if (!this.#cookies.get(COOKIES.refresh)) return null;
    return this.#refresh(scope);
  }

  #refresh(scope: Scope): Promise<string | null> {
    const key = keyOf(scope);
    const existing = this.#inflight.get(key);
    if (existing) return existing;
    const run = this.#queue.then(() => this.#doRefresh(scope));
    this.#queue = run.catch(() => undefined);
    const shared = run.finally(() => this.#inflight.delete(key));
    this.#inflight.set(key, shared);
    return shared;
  }

  async #doRefresh(scope: Scope): Promise<string | null> {
    // Read after any earlier refresh in the queue finished: it may have rotated this token.
    const refreshToken = this.#cookies.get(COOKIES.refresh);
    if (!refreshToken) return null;
    try {
      const tokens = await apiRefresh(
        createApiClient({ baseUrl: apiBase(), fetch: this.#fetch }),
        refreshToken,
        scope.kind === "workspace" ? scope.workspaceId : undefined
      );
      if (scope.kind === "account") {
        this.#storeAccount(tokens);
      } else {
        this.#cookies.set(
          COOKIES.workspace,
          tokens.access_token,
          cookieOptions(secondsLeft(tokens.access_token) || FALLBACK_ACCESS_SECONDS)
        );
        this.#storeRefresh(tokens);
      }
      return tokens.access_token;
    } catch (error) {
      // Every 401 from the refresh route means this refresh token is spent (expired, replayed,
      // revoked, account gone), so keeping the cookies would only retry a dead token (C6). A 403
      // is about the workspace, not the session, and leaves it alone.
      if (isApiError(error) && error.status === 401) this.#clear();
      return null;
    }
  }

  /** `fetch` for a scope: adds the bearer token, and on a 401 acts on what the backend said. */
  fetchFor(scope: Scope): typeof fetch {
    return async (input, init) => {
      const request = new Request(input, init);
      const retry = request.clone() as unknown as typeof request;
      const send = (req: Request, token: string | null) => {
        if (token) req.headers.set("Authorization", `Bearer ${token}`);
        // The Workers `Request` type and the DOM one differ only in `cf` metadata.
        return this.#fetch(req as unknown as Parameters<typeof fetch>[0]);
      };

      const response = await send(request, await this.accessToken(scope));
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

      const minted = await this.#refresh(scope);
      if (minted) return send(retry, minted);
      // A revoked workspace token whose refresh also fails leaves only a new sign in.
      if (failure === "workspace_revoked") this.#clear();
      return this.#ended ? sessionEnded() : response;
    };
  }

  /** The API client for signed-in calls from server code. */
  client(scope: Scope = ACCOUNT): Client {
    const key = keyOf(scope);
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

  /** Switch to a workspace-scoped token. `false` when the backend refuses (not a member, signed out). */
  async enterWorkspace(workspaceId: string): Promise<boolean> {
    return (await this.#refresh(workspace(workspaceId))) !== null;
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
