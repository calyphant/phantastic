import { readAccessToken, readAccountAccessToken, clearAuthTokens } from "#lib/utils/auth-cookies.ts";
import {
  refreshAccountSession,
  refreshWorkspaceSession,
  type RefreshSessionResult,
} from "#lib/utils/auth-session.ts";
import { getActiveWorkspaceId } from "#lib/utils/auth-active-workspace.ts";
import { planTokenRefresh, MIN_REFRESH_MS } from "./auth-refresh-schedule";
import { goto } from "$app/navigation";

const REFRESH_CHANNEL = "calyphant-auth-refresh";

let timer: ReturnType<typeof setTimeout> | null = null;
let channel: BroadcastChannel | null = null;

function scheduleRefresh() {
  clearTimer();

  const plan = planTokenRefresh(readAccountAccessToken(), readAccessToken());
  if (plan.scope === null) return;

  if (!Number.isFinite(plan.delayMs) || plan.delayMs <= 0) {
    void doRefresh();
    return;
  }

  timer = setTimeout(() => void doRefresh(), plan.delayMs);
}

async function doRefresh(): Promise<void> {
  const plan = planTokenRefresh(readAccountAccessToken(), readAccessToken());
  if (plan.scope === null) {
    scheduleRefresh();
    return;
  }

  // We can only refresh the workspace token for the workspace currently being
  // viewed. If the timer happened to target the workspace token while the user
  // is on an account page, defer to the account schedule instead.
  if (plan.scope === "workspace" && !getActiveWorkspaceId()) {
    scheduleRefresh();
    return;
  }

  const result: RefreshSessionResult =
    plan.scope === "account"
      ? await refreshAccountSession()
      : await refreshWorkspaceSession(getActiveWorkspaceId() as string);

  if (result.ok) {
    scheduleRefresh();
    return;
  }

  if (plan.scope === "account") {
    // Account session is genuinely dead → full logout.
    if (
      result.reason === "missing_refresh_token" ||
      result.reason === "session_invalid" ||
      result.reason === "invalid_token_type"
    ) {
      clearAuthTokens();
      goto("/login");
      return;
    }
  } else {
    // Workspace-scoped failure: don't nuke the whole account. If the user was
    // removed from this workspace, send them back to pick another; otherwise
    // retry later (transient lock/network/rate-limit).
    if (result.reason === "workspace_forbidden") {
      goto("/workspaces");
      return;
    }
  }

  // Transient failure — retry later instead of abandoning the timer.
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
