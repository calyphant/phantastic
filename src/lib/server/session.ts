import type { Cookies } from "@sveltejs/kit";
import { dev } from "$app/env";
import { jwtDecode } from "jwt-decode";
import {
  ACCOUNT,
  GUEST_SESSION_ENDED,
  IMPERSONATION_ENDED,
  IMPERSONATION_NO_WORKSPACE,
  REFRESH_REQUIRED,
  SUPPORT_SESSION_ENDED,
  SESSION_ENDED,
  apiBase,
  createApiClient,
  endSupportSession,
  expiryCookie,
  getMe,
  isApiError,
  logout as apiLogout,
  redeemShareLink,
  refresh as apiRefresh,
  scopeKey,
  workspace,
  type Client,
  type Scope,
  type ShareAccess,
  type TokenResponse,
  type UserResponse,
} from "#lib/api/index.ts";
import { classifyAuthFailure, endsSession } from "./auth-failure.ts";

export const COOKIES = {
  /** Account-scoped access token. */
  account: "caly_account_access",
  refresh: "caly_refresh",
  /**
   * A support session token (`type: "support"`). The backend accepts it on `support/session*`
   * only, and this module never attaches it anywhere else (support.md, Authentication).
   */
  support: "caly_support",
  /**
   * An impersonation token: account-level (`workspace_id: null`), read-only, at most 15 minutes,
   * never refreshed (admin.md, `POST /users/{target_user_id}/impersonate`). It sits beside the staff
   * session, which it never replaces.
   */
  impersonate: "caly_impersonate",
  /**
   * The workspace this browser entered last as a member: its id only, so sign-in can land there
   * (D5). It outlives sign-out on purpose and is only followed when the id is in the signed-in
   * person's own workspace list, so it never opens anything they cannot reach.
   */
  lastWorkspace: "caly_last_ws",
} as const;

const LAST_WORKSPACE_SECONDS = 30 * 24 * 60 * 60;

/**
 * The impersonation cookie outlives its token by this much, so a request after the token's end is
 * told the view ended. Without it the cookie would vanish at expiry and the next call would run as
 * the staff member under a page that still says "Viewing as".
 */
const IMPERSONATION_GRACE_SECONDS = 60 * 60;

const WORKSPACE_PREFIX = "caly_ws_";
/** Every cookie this module owns starts with this, which is how sign-out finds them all. */
const OWN_PREFIX = "caly_";

/**
 * One access-token cookie per workspace. A single shared cookie made two tabs on two workspaces
 * swap it on every request, and each swap spends the single-use refresh token.
 */
export const workspaceCookie = (workspaceId: string): string => `${WORKSPACE_PREFIX}${workspaceId}`;

/** The share-link guest session for a workspace: an opaque bearer token, read-only access. */
const GUEST_PREFIX = "caly_guest_";
export const guestCookie = (workspaceId: string): string => `${GUEST_PREFIX}${workspaceId}`;
/** Which workspace a share link (by digest, never the link itself) was redeemed into, to resume it. */
const SHARE_PREFIX = "caly_share_";
const MAX_GUEST_SESSIONS = 5;
/** A share link without an expiry still gets a bounded cookie; reopening the link resumes it. */
const GUEST_COOKIE_SECONDS = 30 * 24 * 60 * 60;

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

/** Whether a session could still be refreshed, for routes that must tell "refresh" from "sign in". */
export const hasRefreshToken = (cookies: Cookies): boolean => Boolean(cookies.get(COOKIES.refresh));

/** What the browser wrappers act on: the same envelope the backend uses, with our own code. */
const unauthorized = (code: string, error: string): Response =>
  Response.json({ code, error, detail: null, request_id: null }, { status: 401 });
const sessionEnded = () => unauthorized(SESSION_ENDED, "Session ended");
const refreshRequired = () => unauthorized(REFRESH_REQUIRED, "Token refresh required");
const guestEnded = () => unauthorized(GUEST_SESSION_ENDED, "Share link access ended");
const impersonationEnded = () => unauthorized(IMPERSONATION_ENDED, "Impersonation ended");
const supportEnded = () => unauthorized(SUPPORT_SESSION_ENDED, "Support session ended");
/** Viewing as someone reaches account routes only: the token cannot open a workspace (admin.md). */
const noWorkspace = (): Response =>
  Response.json(
    {
      code: IMPERSONATION_NO_WORKSPACE,
      error: "Workspaces are closed while viewing as another user",
      detail: null,
      request_id: null,
    },
    { status: 403 }
  );

/** Seconds from now until an ISO time, or `NaN` when it does not parse. */
const secondsUntil = (iso: string): number => (Date.parse(iso) - Date.now()) / 1000;

async function shareCookie(shareToken: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(shareToken));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0"));
  return `${SHARE_PREFIX}${hex.join("").slice(0, 32)}`;
}

interface Credential {
  token: string;
  /** A share-link guest session rather than the person's own workspace token. */
  guest: boolean;
}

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
 * Whose token a call carries. `viewer` is whoever the console is showing: the person, or the user a
 * staff member is viewing as. `staff` is always the signed-in person's own account token, for
 * `admin/*` and `support/*`, which refuse impersonation tokens.
 */
type Caller = "viewer" | "staff";

/** The impersonation cookie's state: a usable token, one past its end, or none at all. */
type Impersonation = { live: string } | "ended" | null;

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
 * - a revoked token, or any 401 from the refresh route, clears every cookie and ends the session;
 * - a share-link guest session is a second, weaker credential for one workspace. It is used only
 *   when the person has no token of their own for it, and minting one removes it.
 */
export class Session {
  #cookies: Cookies;
  #fetch: typeof fetch;
  #queue: Promise<unknown> = Promise.resolve();
  #inflight = new Map<string, Promise<Refreshed>>();
  #clients = new Map<string, Client>();
  #user: Promise<UserResponse | null> | null = null;
  #staffUser: Promise<UserResponse | null> | null = null;
  #ended = false;

  constructor(cookies: Cookies, fetchFn: typeof fetch) {
    this.#cookies = cookies;
    this.#fetch = fetchFn;
  }

  /** Store a sign-in. A new account token starts with no workspace chosen. */
  storeLogin(tokens: TokenResponse): void {
    this.#startSession();
    this.#store(ACCOUNT, tokens);
    this.#ended = false;
    this.#user = null;
  }

  /**
   * Store a pair from a route that may hand back a workspace-scoped access token: email
   * verification does (auth.md, it is scoped to the default workspace just created), and an
   * account route refuses such a token. When the access token names a workspace, it is dropped and
   * the single-use refresh token is exchanged for an account pair, so the cookies always hold an
   * account session. Returns false when that exchange failed (the session is then cleared).
   */
  async storeAccountTokens(tokens: TokenResponse): Promise<boolean> {
    if (!claims(tokens.access_token).workspace_id) {
      this.storeLogin(tokens);
      return true;
    }
    this.#startSession();
    this.#cookies.set(COOKIES.refresh, tokens.refresh_token, cookieOptions(REFRESH_COOKIE_SECONDS));
    this.#ended = false;
    this.#user = null;
    return "token" in (await this.#refresh(ACCOUNT));
  }

  /** What a new sign-in resets: workspace tokens, and views or sessions the last person opened. */
  #startSession(): void {
    for (const { name } of this.#cookies.getAll()) {
      if (name.startsWith(WORKSPACE_PREFIX))
        this.#drop(workspace(name.slice(WORKSPACE_PREFIX.length)));
    }
    // A new sign-in is a new person: views and sessions opened by the last one do not carry over.
    this.#cookies.delete(COOKIES.impersonate, { path: "/" });
    this.#cookies.delete(COOKIES.support, { path: "/" });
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
    if (scope.kind === "workspace") {
      // The person's own token outranks a guest session for the same workspace.
      this.#cookies.delete(guestCookie(scope.workspaceId), { path: "/" });
      this.#trimWorkspaceTokens(scope.workspaceId);
    }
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

  /** Remember the workspace a member just entered, for the next sign-in (D5). */
  rememberWorkspace(workspaceId: string): void {
    if (this.#cookies.get(COOKIES.lastWorkspace) === workspaceId) return;
    this.#cookies.set(COOKIES.lastWorkspace, workspaceId, cookieOptions(LAST_WORKSPACE_SECONDS));
  }

  /** The workspace id the last-used cookie names, unchecked: compare it with the person's list. */
  rememberedWorkspace(): string | null {
    return this.#cookies.get(COOKIES.lastWorkspace) ?? null;
  }

  /**
   * Forget everything this browser holds for one workspace: its token, a guest session, and the
   * share-link mapping that would resume one. Used after a kill event (`workspace_deleted`,
   * `member_left`, `share_link_revoked`), when the access that authorised it no longer exists.
   * The account session and other workspaces are left alone.
   */
  leaveWorkspace(workspaceId: string): void {
    this.#drop(workspace(workspaceId));
    if (this.#cookies.get(COOKIES.lastWorkspace) === workspaceId) {
      this.#cookies.delete(COOKIES.lastWorkspace, { path: "/" });
    }
    this.#cookies.delete(guestCookie(workspaceId), { path: "/" });
    for (const { name, value } of this.#cookies.getAll()) {
      if (name.startsWith(SHARE_PREFIX) && value === workspaceId) {
        this.#cookies.delete(name, { path: "/" });
      }
    }
  }

  #clear(): void {
    for (const { name } of this.#cookies.getAll()) {
      // The last-used workspace holds no credential and is checked against the next sign-in's
      // own list, so it stays (D5).
      if (name.startsWith(OWN_PREFIX) && name !== COOKIES.lastWorkspace) {
        this.#cookies.delete(name, { path: "/" });
      }
    }
    this.#ended = true;
    this.#user = null;
  }

  /**
   * Forget every cookie of this session without calling the API. For flows that already killed
   * the tokens on the server (a password reset or an email change bumps the auth version), where
   * a revoke call would only be refused.
   */
  endLocally(): void {
    this.#clear();
  }

  /** The person's own stored token for the scope when it has at least `minSeconds` left. */
  #own(scope: Scope, minSeconds = MIN_USABLE_SECONDS): string | null {
    const token = this.#cookies.get(accessCookie(scope));
    if (!token || secondsLeft(token) <= minSeconds) return null;
    // A workspace token is only ever sent to the workspace it was minted for (C5).
    if (scope.kind === "workspace" && claims(token).workspace_id !== scope.workspaceId) return null;
    return token;
  }

  #guest(scope: Scope): string | null {
    return scope.kind === "workspace"
      ? (this.#cookies.get(guestCookie(scope.workspaceId)) ?? null)
      : null;
  }

  #impersonationState(): Impersonation {
    const token = this.#cookies.get(COOKIES.impersonate);
    if (!token) return null;
    return secondsLeft(token) > MIN_USABLE_SECONDS ? { live: token } : "ended";
  }

  /**
   * Start viewing as another user with the token `POST /admin/users/{id}/impersonate` returned. The
   * staff session's cookies stay as they are, so stopping returns to it with nothing to restore.
   */
  startImpersonation(token: string, expiresAt: string): void {
    const fromClaims = secondsLeft(token);
    const fromBody = secondsUntil(expiresAt);
    const life = Math.min(
      fromClaims > 0 ? fromClaims : Number.POSITIVE_INFINITY,
      Number.isFinite(fromBody) ? fromBody : FALLBACK_ACCESS_SECONDS
    );
    this.#cookies.set(
      COOKIES.impersonate,
      token,
      cookieOptions(life + IMPERSONATION_GRACE_SECONDS)
    );
    this.#user = null;
  }

  /** Stop viewing as another user. Only the impersonation cookie goes. */
  stopImpersonation(): void {
    this.#cookies.delete(COOKIES.impersonate, { path: "/" });
    this.#user = null;
  }

  /**
   * The view in force, for the "Viewing as" banner: when the token ends, with the server's clock so
   * the browser's countdown corrects its own. `null` when the console shows the person's own
   * session, including once the token has run out.
   */
  impersonation(): { expiresAt: string; serverNow: string } | null {
    const state = this.#impersonationState();
    if (state === null || state === "ended") return null;
    const { exp } = claims(state.live);
    if (exp === undefined) return null;
    return { expiresAt: new Date(exp * 1000).toISOString(), serverNow: new Date().toISOString() };
  }

  /** Whether any impersonation cookie is present, live or spent: workspaces stay closed either way. */
  viewingAs(): boolean {
    return Boolean(this.#cookies.get(COOKIES.impersonate));
  }

  /** What can be sent for the scope right now, as the staff member. Never refreshes. */
  #peek(scope: Scope): Credential | null {
    const own = this.#own(scope);
    if (own) return { token: own, guest: false };
    const guest = this.#guest(scope);
    return guest ? { token: guest, guest: true } : null;
  }

  /**
   * The token to send for the scope right now, or `null`. It never refreshes, so it is safe on
   * any browser-facing route.
   */
  currentToken(scope: Scope): string | null {
    if (this.viewingAs()) {
      if (scope.kind === "workspace") return null;
      const state = this.#impersonationState();
      return state !== null && state !== "ended" ? state.live : null;
    }
    return this.#peek(scope)?.token ?? null;
  }

  async #credential(scope: Scope): Promise<Credential | null> {
    const stored = this.#peek(scope);
    if (stored) return stored;
    if (!this.#cookies.get(COOKIES.refresh)) return null;
    const refreshed = await this.#refresh(scope);
    return "token" in refreshed ? { token: refreshed.token, guest: false } : null;
  }

  /**
   * Make sure the scope has a token with plenty of life left, and say how that went. This is the
   * browser's refresh call: when another tab renewed the token a moment ago, nothing is spent.
   * For a workspace it tries the person's own membership first and falls back to a guest session.
   */
  async ensure(scope: Scope): Promise<TokenOutcome> {
    // The staff refresh token would mint a staff workspace token under a "Viewing as" banner.
    if (scope.kind === "workspace" && this.viewingAs()) return "forbidden";
    if (this.#own(scope, RENEW_AHEAD_SECONDS)) return "ok";
    if (!this.#cookies.get(COOKIES.refresh)) return this.#guest(scope) ? "ok" : "ended";
    const refreshed = await this.#refresh(scope);
    if ("token" in refreshed) return "ok";
    // An ended session has cleared the guest cookie too, so this only rescues the other failures.
    return this.#guest(scope) ? "ok" : refreshed.failure;
  }

  /**
   * Redeem a public share link into a guest session for its workspace and keep it in an httpOnly
   * cookie. Reopening the same link resumes that session instead of consuming another use, and a
   * signed-in member of the workspace gets their own access with nothing redeemed.
   */
  async openShareLink(shareToken: string, idempotencyKey: string): Promise<ShareAccess> {
    const mapping = await shareCookie(shareToken);
    const known = this.#cookies.get(mapping);
    if (known && (await this.#memberOf(known))) {
      return { workspaceId: known, access: "member", expiresAt: null };
    }

    const redeemed = await redeemShareLink(
      createApiClient({ baseUrl: apiBase(), fetch: this.#fetch }),
      shareToken,
      {
        idempotencyKey,
        guestSessionToken: known ? (this.#guest(workspace(known)) ?? undefined) : undefined,
      }
    );
    const { workspaceId, expiresAt } = redeemed;
    const until = expiresAt ? (Date.parse(expiresAt) - Date.now()) / 1000 : Number.NaN;
    const life = Number.isFinite(until)
      ? Math.min(until, GUEST_COOKIE_SECONDS)
      : GUEST_COOKIE_SECONDS;
    this.#cookies.set(mapping, workspaceId, cookieOptions(life));
    if (await this.#memberOf(workspaceId))
      return { workspaceId, access: "member", expiresAt: null };

    this.#cookies.set(guestCookie(workspaceId), redeemed.guestSessionToken, cookieOptions(life));
    this.#cookies.set(
      expiryCookie(workspace(workspaceId)),
      String(Math.floor(Date.now() / 1000 + life)),
      cookieOptions(life, false)
    );
    this.#trimGuestSessions(workspaceId);
    return { workspaceId, access: "guest", expiresAt };
  }

  /** Whether the signed-in person holds, or can mint, their own token for the workspace. */
  async #memberOf(workspaceId: string): Promise<boolean> {
    const scope = workspace(workspaceId);
    if (this.#own(scope)) return true;
    if (!this.#cookies.get(COOKIES.refresh)) return false;
    return "token" in (await this.#refresh(scope));
  }

  #trimGuestSessions(keep: string): void {
    const others = this.#cookies
      .getAll()
      .filter(({ name }) => name.startsWith(GUEST_PREFIX) && name !== guestCookie(keep));
    for (const { name } of others.slice(MAX_GUEST_SESSIONS - 1)) {
      this.#cookies.delete(name, { path: "/" });
    }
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
    if (scope.kind === "workspace" && this.viewingAs()) return { failure: "forbidden" };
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

  /**
   * `fetch` for a scope as the viewer: adds the bearer token, and on a 401 acts on what the backend
   * said. While a staff member views as another user, an account call carries the impersonation
   * token and a workspace call is refused before it leaves (admin.md: the token is account-level).
   */
  fetchFor(scope: Scope, mode: TokenMode = "refresh"): typeof fetch {
    return this.#fetcher(scope, mode, "viewer");
  }

  /** `fetch` with the staff member's own account token, whatever they are viewing as. */
  staffFetch(mode: TokenMode = "refresh"): typeof fetch {
    return this.#fetcher(ACCOUNT, mode, "staff");
  }

  #fetcher(scope: Scope, mode: TokenMode, caller: Caller): typeof fetch {
    return async (input, init) => {
      let request = new Request(input, init);
      if (caller === "viewer" && this.viewingAs()) {
        if (scope.kind === "workspace") return noWorkspace();
        const state = this.#impersonationState();
        if (state !== null && state !== "ended") {
          // Kept so a server load can still answer as the staff member if the view has ended.
          const fallback = mode === "refresh" ? request.clone() : null;
          request.headers.set("Authorization", `Bearer ${state.live}`);
          const response = await this.#fetch(request as unknown as Parameters<typeof fetch>[0]);
          if (response.status !== 401) return response;
          // Never refreshed: a refused impersonation token is over (expired early, or revoked).
          this.stopImpersonation();
          if (!fallback) return impersonationEnded();
          request = fallback as unknown as typeof request;
        } else {
          this.stopImpersonation();
          // The browser's page still says "Viewing as"; it reloads rather than show staff data.
          if (mode === "defer") return impersonationEnded();
        }
        // A server load renders afresh: with the cookie gone, the page is the staff session's own.
      }
      // Only a request that may refresh is ever sent twice.
      const retry = mode === "refresh" ? (request.clone() as unknown as typeof request) : null;
      const send = (req: Request, token: string | null) => {
        if (token) req.headers.set("Authorization", `Bearer ${token}`);
        // The Workers `Request` type and the DOM one differ only in `cf` metadata.
        return this.#fetch(req as unknown as Parameters<typeof fetch>[0]);
      };

      const credential = mode === "refresh" ? await this.#credential(scope) : this.#peek(scope);
      if (!credential && mode === "defer") {
        return this.#cookies.get(COOKIES.refresh) ? refreshRequired() : sessionEnded();
      }

      const response = await send(request, credential?.token ?? null);
      if (response.status !== 401) return response;
      if (this.#ended) return sessionEnded();
      if (credential?.guest && scope.kind === "workspace") {
        // A guest session has no refresh: once refused it is over (expired, or the link revoked).
        this.#cookies.delete(guestCookie(scope.workspaceId), { path: "/" });
        this.#cookies.delete(expiryCookie(scope), { path: "/" });
        return guestEnded();
      }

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

  #cachedClient(key: string, fetchFn: () => typeof fetch): Client {
    let client = this.#clients.get(key);
    if (!client) {
      client = createApiClient({ baseUrl: apiBase(), fetch: fetchFn() });
      this.#clients.set(key, client);
    }
    return client;
  }

  /** The API client for signed-in calls from server code, as the viewer (see `fetchFor`). */
  client(scope: Scope = ACCOUNT): Client {
    return this.#cachedClient(scopeKey(scope), () => this.fetchFor(scope));
  }

  /** The staff member's own account client, for `admin/*` and `support/*` from server code. */
  staffClient(): Client {
    return this.#cachedClient("staff", () => this.staffFetch());
  }

  /** Keep the support session token `POST /support/access-requests/{id}/verify` returned. */
  storeSupport(token: string, expiresAt: string | null): void {
    const fromBody = expiresAt === null ? Number.NaN : secondsUntil(expiresAt);
    const life = Number.isFinite(fromBody) ? fromBody : secondsLeft(token);
    this.#cookies.set(COOKIES.support, token, cookieOptions(life));
  }

  /** Whether a support session token is held and not yet past its end. */
  hasSupportSession(): boolean {
    const token = this.#cookies.get(COOKIES.support);
    return Boolean(token) && secondsLeft(token!) > MIN_USABLE_SECONDS;
  }

  /**
   * `fetch` with the support session token, and nothing else, for `support/session*`. It never
   * falls back to another token, and a refused token is dropped (support.md: on
   * `401 SUPPORT_SESSION_ENDED`, drop the token).
   */
  supportFetch(): typeof fetch {
    return async (input, init) => {
      const token = this.#cookies.get(COOKIES.support);
      if (!token) return supportEnded();
      const request = new Request(input, init);
      request.headers.set("Authorization", `Bearer ${token}`);
      const response = await this.#fetch(request as unknown as Parameters<typeof fetch>[0]);
      if (response.status === 401) this.#cookies.delete(COOKIES.support, { path: "/" });
      return response;
    };
  }

  /** The client for `support/session*` from server code. */
  supportClient(): Client {
    return this.#cachedClient("support", () => this.supportFetch());
  }

  /** End the support session on the backend, then forget its token. Safe to call twice. */
  async endSupport(): Promise<void> {
    try {
      if (this.#cookies.get(COOKIES.support)) await endSupportSession(this.supportClient());
    } catch {
      // Ended already, or the backend is down: the grant still runs out on its own within the hour.
    } finally {
      this.#cookies.delete(COOKIES.support, { path: "/" });
    }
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

  /**
   * The signed-in person themselves, even while they view as someone else: `user()` is then the
   * viewed user, who is never a superadmin, so staff guards read this. Memoised for the request.
   */
  staffUser(): Promise<UserResponse | null> {
    if (!this.viewingAs()) return this.user();
    this.#staffUser ??=
      this.#cookies.get(COOKIES.refresh) || this.#cookies.get(COOKIES.account)
        ? getMe(this.staffClient()).catch(() => null)
        : Promise.resolve(null);
    return this.#staffUser;
  }

  /**
   * How this browser reaches a workspace right now: the person's own membership, a share-link guest
   * session, or not at all. Call it after `ensure`, which is what mints or renews the token.
   */
  workspaceAccess(workspaceId: string): "member" | "guest" | null {
    if (this.viewingAs()) return null;
    const credential = this.#peek(workspace(workspaceId));
    return credential === null ? null : credential.guest ? "guest" : "member";
  }

  /** Sign out: the API call may fail, the cookies go regardless. */
  async signOut(): Promise<void> {
    try {
      // `POST /auth/logout` needs the account token. Without it the backend answers 401 and the
      // refresh token stays usable by anyone who copied it (C5).
      // The staff member's own token: an impersonation token would be refused as read-only.
      const access = (await this.#credential(ACCOUNT))?.token ?? null;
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
