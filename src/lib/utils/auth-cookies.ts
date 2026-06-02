import type { AuthTokens } from "$lib/api";

const ACCESS_COOKIE = "caly_access";
const REFRESH_COOKIE = "caly_refresh";
const ACCESS_MAX_AGE_SECONDS = 60 * 60; // 1 hour
const REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

function buildCookie(name: string, value: string, maxAgeSeconds: number): string {
  const secure = typeof window !== "undefined" && window.location.protocol === "https:";
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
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

export function readRefreshToken(): string | null {
  return readAuthCookie(REFRESH_COOKIE);
}

export function persistAuthTokens(tokens: AuthTokens): void {
  if (typeof document === "undefined") return;
  document.cookie = buildCookie(ACCESS_COOKIE, tokens.access_token, ACCESS_MAX_AGE_SECONDS);
  document.cookie = buildCookie(REFRESH_COOKIE, tokens.refresh_token, REFRESH_MAX_AGE_SECONDS);
}

export function clearAuthTokens(): void {
  if (typeof document === "undefined") return;
  document.cookie = `${ACCESS_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`;
  document.cookie = `${REFRESH_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`;
}
