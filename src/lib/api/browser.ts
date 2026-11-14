import { createApiClient, type Client } from "./client";
import { toApiError } from "./errors";
import { createProxyFetch } from "./proxy-fetch";
import { ACCOUNT, WORKSPACE_HEADER, type Scope } from "./scope";

type Listener = () => void;
const sessionEndedListeners = new Set<Listener>();

/** Called when the session is gone, so the UI can drop account state, caches and timers. */
export function onSessionEnded(listener: Listener): () => void {
  sessionEndedListeners.add(listener);
  return () => sessionEndedListeners.delete(listener);
}

const notifyEnded = () => sessionEndedListeners.forEach((listener) => listener());

const proxyFetch = createProxyFetch(notifyEnded);

const clients = new Map<string, Client>();

/**
 * The signed-in client for the browser. It is same-origin, so the generated `/api/v1/...` routes
 * reach our proxy, which attaches the token from the httpOnly cookie for the scope named here.
 * The browser never sees a token (C10).
 */
export function browserClient(scope: Scope = ACCOUNT): Client {
  const key = scope.kind === "account" ? "account" : scope.workspaceId;
  let client = clients.get(key);
  if (!client) {
    client = createApiClient({
      baseUrl: globalThis.location?.origin ?? "",
      fetch: (input, init) => {
        const request = new Request(input, init);
        if (scope.kind === "workspace") request.headers.set(WORKSPACE_HEADER, scope.workspaceId);
        return proxyFetch(request);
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

/** Choose the workspace this browser works in: the server swaps in a workspace-scoped token. */
export async function enterWorkspace(workspaceId: string): Promise<void> {
  const response = await post("/api/session/workspace", { workspace_id: workspaceId });
  if (!response.ok) throw toApiError(await response.json().catch(() => null), response);
}

export async function signOut(): Promise<void> {
  await post("/api/session/logout").catch(() => undefined);
  notifyEnded();
}
