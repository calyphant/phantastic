import type { AuthTokens } from "#lib/api/index.ts";

const ACCESS_COOKIE = "caly_access";
const ACCOUNT_ACCESS_COOKIE = "caly_account_access";
const REFRESH_COOKIE = "caly_refresh";
const REMEMBER_COOKIE = "caly_remember";
const ACCESS_MAX_AGE_SECONDS = 60 * 60; // 1 hour
const REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const REFRESH_CHANNEL = "calyphant-auth-refresh";

function broadcastSessionCleared(): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(REFRESH_CHANNEL);
  channel.postMessage({ type: "session_cleared" });
  channel.close();
}

export interface PersistAuthTokenOptions {
  remember?: boolean;
  accessScope?: "current" | "account";
}

function buildCookie(name: string, value: string, maxAgeSeconds?: number): string {
  const secure = typeof window !== "undefined" && window.location.protocol === "https:";
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "SameSite=Lax",
    ...(maxAgeSeconds === undefined ? [] : [`Max-Age=${maxAgeSeconds}`]),
  ];

  if (secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}

export function readAuthCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.split("; ").find((entry) => entry.startsWith(`${name}=`));
  if (!match) return null;
  return decodeURIComponent(match.slice(name.length + 1));
}

export function readAccessToken(): string | null {
  return readAuthCookie(ACCESS_COOKIE);
}

export function readAccountAccessToken(): string | null {
  return readAuthCookie(ACCOUNT_ACCESS_COOKIE);
}

export function readRefreshToken(): string | null {
  return readAuthCookie(REFRESH_COOKIE);
}

export function readAuthRememberPreference(): boolean {
  return readAuthCookie(REMEMBER_COOKIE) !== "0";
}

export function persistAuthTokens(tokens: AuthTokens, options: PersistAuthTokenOptions = {}): void {
  if (typeof document === "undefined") return;
  const remember = options.remember ?? readAuthRememberPreference();
  const accessCookie = options.accessScope === "account" ? ACCOUNT_ACCESS_COOKIE : ACCESS_COOKIE;
  document.cookie = buildCookie(
    accessCookie,
    tokens.access_token,
    remember ? ACCESS_MAX_AGE_SECONDS : undefined
  );
  document.cookie = buildCookie(
    REFRESH_COOKIE,
    tokens.refresh_token,
    remember ? REFRESH_MAX_AGE_SECONDS : undefined
  );
  document.cookie = buildCookie(
    REMEMBER_COOKIE,
    remember ? "1" : "0",
    remember ? REFRESH_MAX_AGE_SECONDS : undefined
  );
}

export function clearAuthTokens(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${ACCESS_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`;
  document.cookie = `${ACCOUNT_ACCESS_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`;
  document.cookie = `${REFRESH_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`;
  document.cookie = `${REMEMBER_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`;
  broadcastSessionCleared();
}
