import { createApiClient, type Client } from "./client";
import { toApiError } from "./errors";
import { newIdempotencyKey } from "./idempotency";
import { SESSION_ENDED, createProxyFetch } from "./proxy-fetch";
import { ACCOUNT, WORKSPACE_HEADER, scopeKey, type Scope } from "./scope";
import { isFresh, refreshSession } from "./session-refresh";

type Listener = () => void;
const sessionEndedListeners = new Set<Listener>();

/** Called when the session is gone, so the UI can drop account state, caches and timers. */
export function onSessionEnded(listener: Listener): () => void {
  sessionEndedListeners.add(listener);
  return () => sessionEndedListeners.delete(listener);
}

const notifyEnded = () => sessionEndedListeners.forEach((listener) => listener());

const workspaceLeftListeners = new Set<(workspaceId: string) => void>();

/** Called when this browser drops access to one workspace, so feature state for it can be cleared. */
export function onWorkspaceLeft(listener: (workspaceId: string) => void): () => void {
  workspaceLeftListeners.add(listener);
  return () => workspaceLeftListeners.delete(listener);
}

const notifyWorkspaceLeft = (workspaceId: string) =>
  workspaceLeftListeners.forEach((listener) => listener(workspaceId));

const impersonationEndedListeners = new Set<Listener>();

/**
 * Called when a staff member's view as another user has ended. The page on screen still shows that
 * user, so the listener reloads its data, which the server now answers as the staff member.
 */
export function onImpersonationEnded(listener: Listener): () => void {
  impersonationEndedListeners.add(listener);
  return () => impersonationEndedListeners.delete(listener);
}

const roleRefusedListeners = new Set<(workspaceId: string) => void>();

/**
 * Called when a workspace call is refused with `INSUFFICIENT_ROLE`. The role the page was rendered
 * with may be stale (changed by an admin in another tab or by another person), so the listener
 * reloads it rather than leave controls on screen that the backend now refuses.
 */
export function onRoleRefused(listener: (workspaceId: string) => void): () => void {
  roleRefusedListeners.add(listener);
  return () => roleRefusedListeners.delete(listener);
}

const networkFailureListeners = new Set<Listener>();

/**
 * Called when a call through the proxy got no answer at all (the request never arrived or its
 * answer was lost), so the connectivity monitor can check whether the site is still reachable.
 * A call the caller aborted is not a network failure.
 */
export function onNetworkFailure(listener: Listener): () => void {
  networkFailureListeners.add(listener);
  return () => networkFailureListeners.delete(listener);
}

/** Resolves when a call may be sent; rejects with the signal's reason if it is aborted first. */
export type OfflineGate = (signal: AbortSignal) => Promise<void>;

let offlineGate: OfflineGate | null = null;

/**
 * While the site is offline, calls are held here and sent once it is back, so work started just
 * before the connection dropped carries on instead of failing (the page is blocked meanwhile).
 * Holding is not a retry (C14): nothing was sent. A call that was already on the wire when the
 * connection dropped fails as usual, because whether it arrived is unknown. One gate per tab;
 * `null` removes it.
 */
export function setOfflineGate(gate: OfflineGate | null): void {
  offlineGate = gate;
}

const proxyFetch = createProxyFetch({
  onEnd: notifyEnded,
  onRoleRefused: (workspaceId) => roleRefusedListeners.forEach((listener) => listener(workspaceId)),
  onImpersonationEnd: () => impersonationEndedListeners.forEach((listener) => listener()),
  isFresh,
  refresh: refreshSession,
});

const clients = new Map<string, Client>();
/** The scopes this tab has called with, which are the ones worth keeping fresh. */
const used = new Map<string, Scope>();

/**
 * The signed-in client for the browser. It is same-origin, so the generated `/api/v1/...` routes
 * reach our proxy, which attaches the token from the httpOnly cookie for the scope named here.
 * The browser never sees a token (C10).
 */
export function browserClient(scope: Scope = ACCOUNT): Client {
  const key = scopeKey(scope);
  let client = clients.get(key);
  if (!client) {
    used.set(key, scope);
    client = createApiClient({
      baseUrl: globalThis.location?.origin ?? "",
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (scope.kind === "workspace") request.headers.set(WORKSPACE_HEADER, scope.workspaceId);
        if (offlineGate) await offlineGate(request.signal);
        try {
          return await proxyFetch(request, scope);
        } catch (error) {
          // `fetch` rejects with a TypeError when no answer came back at all.
          if (error instanceof TypeError && !request.signal.aborted) {
            networkFailureListeners.forEach((listener) => listener());
          }
          throw error;
        }
      },
    });
    clients.set(key, client);
  }
  return client;
}

async function post(path: string, body?: unknown): Promise<Response> {
  try {
    return await fetch(path, {
      method: "POST",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw toApiError(null);
  }
}

/** Sign in through our server so the tokens land in httpOnly cookies. One message covers every failure (C11). */
export async function signIn(body: { email: string; password: string }): Promise<void> {
  const response = await post("/api/session/login", body);
  if (!response.ok) throw toApiError(await response.json().catch(() => null), response);
}

/**
 * Get a workspace-scoped token for the workspace this tab is about to work in. It throws when the
 * backend refuses (not a member, session over).
 */
export async function enterWorkspace(workspaceId: string): Promise<void> {
  let response: Response;
  try {
    response = await refreshSession({ kind: "workspace", workspaceId });
  } catch {
    throw toApiError(null);
  }
  if (!response.ok) throw toApiError(await response.json().catch(() => null), response);
}

/**
 * Refresh this tab's tokens when it comes back into view, before the person clicks anything. A
 * navigation's server `load` refreshes on its own, outside the cross-tab lock, so the less often
 * it finds a stale token the better. Returns the teardown.
 */
export function keepSessionFresh(): () => void {
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    for (const scope of used.values()) {
      if (isFresh(scope)) continue;
      void refreshSession(scope)
        .then(async (response) => {
          const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
          if (response.status === 401 && body?.code === SESSION_ENDED) notifyEnded();
        })
        // Offline on return is not news: the next call reports it.
        .catch(() => undefined);
    }
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => document.removeEventListener("visibilitychange", onVisible);
}

/** What opening a share link gave this browser. */
export interface ShareAccess {
  workspaceId: string;
  /** `member` when the signed-in person already belongs to the workspace; otherwise a read-only guest. */
  access: "guest" | "member";
  /** When guest access ends, or `null` when it has no end or the person is a member. */
  expiresAt: string | null;
}

/**
 * Open a public share link. Our server redeems it and keeps the guest session in an httpOnly
 * cookie; the browser never holds it. Pass the same `idempotencyKey` when retrying one attempt, so
 * the retry does not consume another use of the link (C49).
 */
export async function openShareLink(
  token: string,
  idempotencyKey: string = newIdempotencyKey()
): Promise<ShareAccess> {
  const response = await post("/api/session/share", { token, idempotency_key: idempotencyKey });
  const body = (await response.json().catch(() => null)) as {
    workspace_id: string;
    access: ShareAccess["access"];
    expires_at: string | null;
  } | null;
  if (!response.ok || !body) throw toApiError(body, response);
  return { workspaceId: body.workspace_id, access: body.access, expiresAt: body.expires_at };
}

/**
 * Drop this browser's access to one workspace, after the server said it is gone (a kill event on
 * the workspace socket). Leaves the account session and other workspaces alone. `notice` is the
 * code the next page shows once. A failure is not reported: the access is gone on the server
 * either way, and the next call says so.
 */
export async function leaveWorkspace(workspaceId: string, notice?: string): Promise<void> {
  const key = scopeKey({ kind: "workspace", workspaceId });
  used.delete(key);
  clients.delete(key);
  notifyWorkspaceLeft(workspaceId);
  const query = notice ? `?notice=${encodeURIComponent(notice)}` : "";
  await fetch(`/api/session/workspace/${encodeURIComponent(workspaceId)}${query}`, {
    method: "DELETE",
  }).catch(() => undefined);
}

/**
 * Stop viewing the console as another user. Only the view's cookie goes; the staff session stays.
 * The caller reloads its data afterwards.
 */
export async function stopImpersonation(): Promise<void> {
  const response = await fetch("/api/session/impersonate", { method: "DELETE" }).catch(() => null);
  if (!response?.ok)
    throw toApiError(await response?.json().catch(() => null), response ?? undefined);
}

/** End the support session this browser holds. Safe when it already ended. */
export async function closeSupportSession(): Promise<void> {
  const response = await fetch("/api/session/support", { method: "DELETE" }).catch(() => null);
  if (!response?.ok)
    throw toApiError(await response?.json().catch(() => null), response ?? undefined);
}

export async function signOut(): Promise<void> {
  await post("/api/session/logout").catch(() => undefined);
  used.clear();
  notifyEnded();
}
