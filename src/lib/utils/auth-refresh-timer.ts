import { decodeJwtClaims } from "$lib/utils/jwt";
import { readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
import { refreshAccountSession, type RefreshSessionResult } from "$lib/utils/auth-session";
import { goto } from "$app/navigation";
import { clearAuthTokens } from "$lib/utils/auth-cookies";

const REFRESH_MARGIN = 0.8;
const MIN_REFRESH_MS = 10_000;
const REFRESH_CHANNEL = "calyphant-auth-refresh";

let timer: ReturnType<typeof setTimeout> | null = null;
let channel: BroadcastChannel | null = null;

function tokenExpiresInMs(): number | null {
  const token = readAccessToken() ?? readAccountAccessToken();
  if (!token) return null;

  const claims = decodeJwtClaims(token);
  if (!claims?.exp) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const remainingSec = claims.exp - nowSec;
  if (remainingSec <= 0) return 0;
  return remainingSec * 1000;
}

function scheduleRefresh() {
  clearTimer();
  const remainingMs = tokenExpiresInMs();
  if (remainingMs === null) return;

  if (remainingMs <= 0) {
    void doRefresh();
    return;
  }

  const delayMs = Math.max(remainingMs * REFRESH_MARGIN, MIN_REFRESH_MS);
  timer = setTimeout(() => void doRefresh(), delayMs);
}

async function doRefresh(): Promise<void> {
  const result: RefreshSessionResult = await refreshAccountSession();

  if (result.ok) {
    scheduleRefresh();
    return;
  }

  if (
    result.reason === "missing_refresh_token" ||
    result.reason === "session_invalid" ||
    result.reason === "invalid_token_type"
  ) {
    clearAuthTokens();
    goto("/login");
    return;
  }

  // Transient failure (lock contention, network error, rate limit, etc.) - retry later
  // instead of abandoning the timer, since the refresh token itself may still be valid.
  timer = setTimeout(() => void doRefresh(), MIN_REFRESH_MS);
}

function handleBroadcast(event: MessageEvent) {
  if (event.data?.type === "tokens_refreshed") {
    scheduleRefresh();
  } else if (event.data?.type === "session_cleared") {
    clearTimer();
  }
}

function clearTimer() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

export function startRefreshTimer(): void {
  scheduleRefresh();

  if (typeof BroadcastChannel !== "undefined" && !channel) {
    channel = new BroadcastChannel(REFRESH_CHANNEL);
    channel.addEventListener("message", handleBroadcast);
  }
}

export function stopRefreshTimer(): void {
  clearTimer();
  if (channel) {
    channel.removeEventListener("message", handleBroadcast);
    channel.close();
    channel = null;
  }
}
