import { createCalyphantApi, type AuthRefreshFailureType, type AuthTokens } from "#lib/api/index.ts";
import {
  clearAuthTokens,
  persistAuthTokens,
  readAccessToken,
  readAuthRememberPreference,
  readRefreshToken,
} from "#lib/utils/auth-cookies.ts";

export type RefreshScope = { kind: "account" } | { kind: "workspace"; workspaceId: string };

export type RefreshSessionResult =
  | { ok: true; accessToken: string; tokens: AuthTokens; scope: RefreshScope }
  | {
      ok: false;
      reason: "missing_refresh_token" | AuthRefreshFailureType | "lock_timeout" | "network_error";
      message: string;
    };

let cachedApi: ReturnType<typeof createCalyphantApi> | null = null;
function getApi(): ReturnType<typeof createCalyphantApi> {
  if (!cachedApi) cachedApi = createCalyphantApi();
  return cachedApi;
}

const REFRESH_LOCK_KEY = "caly_refresh_lock";
const REFRESH_LOCK_TTL_MS = 8_000;
const REFRESH_LOCK_RENEW_MS = REFRESH_LOCK_TTL_MS / 2;
const REFRESH_LOCK_POLL_MS = 120;
const REFRESH_CHANNEL = "calyphant-auth-refresh";

type RefreshLockAttempt = "acquired" | "busy" | "unavailable";
type RefreshLockHandle = { owner: string; release: () => void };

interface RefreshLockManager {
  request<T>(
    name: string,
    options: { mode: "exclusive"; ifAvailable: true },
    callback: (lock: unknown | null) => T | Promise<T>
  ): Promise<T>;
}

let refreshInFlight: { scopeKey: string; promise: Promise<RefreshSessionResult> } | null = null;

function scopeKey(scope: RefreshScope): string {
  return scope.kind === "workspace" ? `workspace:${scope.workspaceId}` : "account";
}

function ownerId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}:${Math.random()}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function now(): number {
  return Date.now();
}

function getRefreshLockStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function getRefreshLockManager(): RefreshLockManager | null {
  try {
    const navigatorWithLocks = globalThis.navigator as
      | (Navigator & { locks?: RefreshLockManager })
      | undefined;
    return navigatorWithLocks?.locks ?? null;
  } catch {
    return null;
  }
}

function writeRefreshLock(storage: Storage, owner: string): boolean | null {
  try {
    storage.setItem(
      REFRESH_LOCK_KEY,
      JSON.stringify({ owner, expiresAt: now() + REFRESH_LOCK_TTL_MS })
    );

    const stored = JSON.parse(storage.getItem(REFRESH_LOCK_KEY) ?? "{}") as {
      owner?: string;
    };
    return stored.owner === owner;
  } catch {
    return null;
  }
}

function tryAcquireRefreshLock(owner: string): RefreshLockAttempt {
  const storage = getRefreshLockStorage();
  if (!storage) return "unavailable";

  try {
    const raw = storage.getItem(REFRESH_LOCK_KEY);
    if (raw) {
      try {
        const lock = JSON.parse(raw) as { owner?: string; expiresAt?: number };
        if (lock.owner && lock.expiresAt && lock.expiresAt > now() && lock.owner !== owner) {
          return "busy";
        }
      } catch {
        storage.removeItem(REFRESH_LOCK_KEY);
      }
    }
  } catch {
    return "unavailable";
  }

  const acquired = writeRefreshLock(storage, owner);
  if (acquired === null) return "unavailable";
  return acquired ? "acquired" : "busy";
}

function renewRefreshLock(owner: string): void {
  const storage = getRefreshLockStorage();
  if (!storage) return;

  try {
    const lock = JSON.parse(storage.getItem(REFRESH_LOCK_KEY) ?? "{}") as {
      owner?: string;
    };
    if (lock.owner === owner) writeRefreshLock(storage, owner);
  } catch {
    // Refresh tokens are single-use, so a lock owner that cannot renew must not throw
    // and abandon the in-flight request.
  }
}

function startRefreshLockRenewal(owner: string): ReturnType<typeof setInterval> | null {
  if (!getRefreshLockStorage()) return null;
  return setInterval(() => renewRefreshLock(owner), REFRESH_LOCK_RENEW_MS);
}

async function acquireBrowserRefreshLock(owner: string): Promise<RefreshLockHandle | null> {
  const locks = getRefreshLockManager();
  if (!locks) return null;

  let resolveAcquired: (lock: RefreshLockHandle | null) => void = () => {};
  const acquired = new Promise<RefreshLockHandle | null>((resolve) => {
    resolveAcquired = resolve;
  });

  const held = locks.request(
    REFRESH_LOCK_KEY,
    { mode: "exclusive", ifAvailable: true },
    async (lock) => {
      if (!lock) {
        resolveAcquired(null);
        return;
      }

      await new Promise<void>((releaseLock) => {
        let released = false;
        resolveAcquired({
          owner,
          release: () => {
            if (released) return;
            released = true;
            releaseLock();
          },
        });
      });
    }
  );

  void held.catch(() => resolveAcquired(null));
  return acquired;
}

function releaseRefreshLock(owner: string): void {
  const storage = getRefreshLockStorage();
  if (!storage) return;

  try {
    const lock = JSON.parse(storage.getItem(REFRESH_LOCK_KEY) ?? "{}") as {
      owner?: string;
    };
    if (lock.owner === owner) storage.removeItem(REFRESH_LOCK_KEY);
  } catch {
    try {
      storage.removeItem(REFRESH_LOCK_KEY);
    } catch {
      // Storage access can be denied after the lock was acquired; same-tab in-flight state still unwinds.
    }
  }
}

function broadcastAuthRefresh(type: "tokens_refreshed" | "session_cleared"): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(REFRESH_CHANNEL);
  channel.postMessage({ type });
  channel.close();
}

async function acquireRefreshLock(): Promise<RefreshLockHandle | null> {
  const owner = ownerId();
  const deadline = now() + REFRESH_LOCK_TTL_MS;

  while (now() < deadline) {
    const attempt = tryAcquireRefreshLock(owner);
    if (attempt === "acquired") {
      const renewal = startRefreshLockRenewal(owner);
      return {
        owner,
        release: () => {
          if (renewal) clearInterval(renewal);
          releaseRefreshLock(owner);
        },
      };
    }
    if (attempt === "unavailable") {
      return acquireBrowserRefreshLock(owner);
    }
    await sleep(REFRESH_LOCK_POLL_MS);
  }

  return null;
}

export async function refreshAuthSession(scope: RefreshScope): Promise<RefreshSessionResult> {
  const requestedScopeKey = scopeKey(scope);
  if (refreshInFlight) {
    const activeScopeKey = refreshInFlight.scopeKey;
    const activeResult = await refreshInFlight.promise;
    if (!activeResult.ok || activeScopeKey === requestedScopeKey) return activeResult;
    return refreshAuthSession(scope);
  }

  const promise = performRefresh(scope);
  refreshInFlight = { scopeKey: requestedScopeKey, promise };

  try {
    return await promise;
  } finally {
    if (refreshInFlight?.promise === promise) refreshInFlight = null;
  }
}

export function refreshAccountSession(): Promise<RefreshSessionResult> {
  return refreshAuthSession({ kind: "account" });
}

export function refreshWorkspaceSession(workspaceId: string): Promise<RefreshSessionResult> {
  return refreshAuthSession({ kind: "workspace", workspaceId });
}

async function performRefresh(scope: RefreshScope): Promise<RefreshSessionResult> {
  if (!readRefreshToken()) {
    clearAuthTokens();
    return {
      ok: false,
      reason: "missing_refresh_token",
      message: "No refresh token is available.",
    };
  }

  const lock = await acquireRefreshLock();
  if (!lock) {
    return {
      ok: false,
      reason: "lock_timeout",
      message: "Another refresh attempt did not finish in time.",
    };
  }

  try {
    const refreshToken = readRefreshToken();
    if (!refreshToken) {
      clearAuthTokens();
      return {
        ok: false,
        reason: "missing_refresh_token",
        message: "No refresh token is available.",
      };
    }

    const result = await getApi().iam.auth.refresh(
      scope.kind === "workspace"
        ? { refresh_token: refreshToken, workspace_id: scope.workspaceId }
        : { refresh_token: refreshToken }
    );

    if (result.ok) {
      persistAuthTokens(result.data, {
        remember: readAuthRememberPreference(),
        accessScope: scope.kind === "account" ? "account" : "current",
      });
      broadcastAuthRefresh("tokens_refreshed");
      return { ok: true, accessToken: result.data.access_token, tokens: result.data, scope };
    }

    const failureType = getApi().iam.auth.classifyRefreshFailure(result);
    if (
      failureType === "session_invalid" ||
      failureType === "invalid_token_type" ||
      failureType === "validation"
    ) {
      clearAuthTokens();
      broadcastAuthRefresh("session_cleared");
    }

    return {
      ok: false,
      reason: failureType,
      message: result.error.error ?? "Could not refresh the session.",
    };
  } catch {
    return {
      ok: false,
      reason: "network_error",
      message: "Could not reach the server to refresh the session.",
    };
  } finally {
    lock.release();
  }
}

export function currentAccessToken(): string | null {
  return readAccessToken();
}
