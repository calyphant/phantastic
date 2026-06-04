import { createCalyphantApi, type AuthRefreshFailureType, type AuthTokens } from "$lib/api";
import {
  clearAuthTokens,
  persistAuthTokens,
  readAccessToken,
  readAuthRememberPreference,
  readRefreshToken,
} from "$lib/utils/auth-cookies";

export type RefreshScope = { kind: "account" } | { kind: "workspace"; workspaceId: string };

export type RefreshSessionResult =
  | { ok: true; accessToken: string; tokens: AuthTokens; scope: RefreshScope }
  | {
      ok: false;
      reason: "missing_refresh_token" | AuthRefreshFailureType | "lock_timeout" | "network_error";
      message: string;
    };

const api = createCalyphantApi();
const REFRESH_LOCK_KEY = "caly_refresh_lock";
const REFRESH_LOCK_TTL_MS = 8_000;
const REFRESH_LOCK_POLL_MS = 120;
const REFRESH_CHANNEL = "calyphant-auth-refresh";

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

function tryAcquireRefreshLock(owner: string): boolean {
  if (typeof localStorage === "undefined") return true;

  const raw = localStorage.getItem(REFRESH_LOCK_KEY);
  if (raw) {
    try {
      const lock = JSON.parse(raw) as { owner?: string; expiresAt?: number };
      if (lock.owner && lock.expiresAt && lock.expiresAt > now() && lock.owner !== owner) {
        return false;
      }
    } catch {
      localStorage.removeItem(REFRESH_LOCK_KEY);
    }
  }

  localStorage.setItem(
    REFRESH_LOCK_KEY,
    JSON.stringify({ owner, expiresAt: now() + REFRESH_LOCK_TTL_MS })
  );

  try {
    const stored = JSON.parse(localStorage.getItem(REFRESH_LOCK_KEY) ?? "{}") as {
      owner?: string;
    };
    return stored.owner === owner;
  } catch {
    return false;
  }
}

function releaseRefreshLock(owner: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    const lock = JSON.parse(localStorage.getItem(REFRESH_LOCK_KEY) ?? "{}") as {
      owner?: string;
    };
    if (lock.owner === owner) localStorage.removeItem(REFRESH_LOCK_KEY);
  } catch {
    localStorage.removeItem(REFRESH_LOCK_KEY);
  }
}

function broadcastAuthRefresh(type: "tokens_refreshed" | "session_cleared"): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(REFRESH_CHANNEL);
  channel.postMessage({ type });
  channel.close();
}

async function acquireRefreshLock(): Promise<{ owner: string; release: () => void } | null> {
  const owner = ownerId();
  const deadline = now() + REFRESH_LOCK_TTL_MS;

  while (now() < deadline) {
    if (tryAcquireRefreshLock(owner)) {
      return { owner, release: () => releaseRefreshLock(owner) };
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

    const result = await api.iam.auth.refresh(
      scope.kind === "workspace"
        ? { refresh_token: refreshToken, workspace_id: scope.workspaceId }
        : { refresh_token: refreshToken }
    );

    if (result.ok) {
      persistAuthTokens(result.data, { remember: readAuthRememberPreference() });
      broadcastAuthRefresh("tokens_refreshed");
      return { ok: true, accessToken: result.data.access_token, tokens: result.data, scope };
    }

    const failureType = api.iam.auth.classifyRefreshFailure(result);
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
