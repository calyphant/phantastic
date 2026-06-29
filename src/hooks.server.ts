// src/hooks.server.ts
import * as Sentry from "@sentry/sveltekit";
import { sequence } from "@sveltejs/kit/hooks";
import type { Handle } from "@sveltejs/kit";
import { env } from "$env/dynamic/public";
import { decodeJwtClaims, isTokenExpired } from "$lib/utils/jwt.js";
import type { AuthTokens } from "$lib/api";

const dsn = import.meta.env.PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: import.meta.env.PUBLIC_APP_ENV ?? "development",
    tracesSampleRate: 0.1,
    enabled: import.meta.env.PUBLIC_APP_ENV === "production",
  });
}

const API_BASE = (env.PUBLIC_API_BASE_URL ?? "").replace(/\/+$/, "") || "/api/v1";

function userFromClaims(claims: ReturnType<typeof decodeJwtClaims>) {
  if (!claims) return null;
  return {
    id: claims.sub,
    email: claims.email ?? "",
    full_name: null,
    tier: claims.tier ?? "explorer",
    is_superadmin: claims.is_superadmin ?? false,
  };
}

function setCookieFromTokens(
  event: Parameters<Handle>[0]["event"],
  tokens: AuthTokens,
  remember: boolean,
  scope: "account" | "current"
) {
  const accessCookie = scope === "account" ? "caly_account_access" : "caly_access";
  const accessMaxAge = remember ? 60 * 60 : undefined;
  const refreshMaxAge = remember ? 60 * 60 * 24 * 30 : undefined;

  event.cookies.set(accessCookie, tokens.access_token, {
    path: "/",
    sameSite: "lax",
    secure: event.url.protocol === "https:",
    httpOnly: false,
    ...(accessMaxAge !== undefined && { maxAge: accessMaxAge }),
  });
  event.cookies.set("caly_refresh", tokens.refresh_token, {
    path: "/",
    sameSite: "lax",
    secure: event.url.protocol === "https:",
    httpOnly: false,
    ...(refreshMaxAge !== undefined && { maxAge: refreshMaxAge }),
  });
}

async function serverRefresh(
  event: Parameters<Handle>[0]["event"],
  refreshToken: string,
  workspaceId?: string
): Promise<AuthTokens | null> {
  const apiBase = API_BASE.startsWith("http") ? API_BASE : `${event.url.origin}${API_BASE}`;
  const url = apiBase.endsWith("/api/v1")
    ? `${apiBase}/auth/refresh`
    : `${apiBase}/api/v1/auth/refresh`;

  try {
    const body: Record<string, string> = { refresh_token: refreshToken };
    if (workspaceId) body.workspace_id = workspaceId;

    const res = await event.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (res.ok) return (await res.json()) as AuthTokens;
    return null;
  } catch {
    return null;
  }
}

const sessionHandle: Handle = async ({ event, resolve }) => {
  const accessToken = event.cookies.get("caly_access") ?? null;
  const accountAccessToken = event.cookies.get("caly_account_access") ?? null;
  const refreshToken = event.cookies.get("caly_refresh") ?? null;
  const remember = event.cookies.get("caly_remember") !== "0";

  event.locals.accessToken = accessToken;
  event.locals.accountAccessToken = accountAccessToken;
  event.locals.refreshToken = refreshToken;
  event.locals.user = null;

  const tokenCandidates = [accessToken, accountAccessToken];
  for (const token of tokenCandidates) {
    if (!token) continue;
    const claims = decodeJwtClaims(token);
    if (claims && !isTokenExpired(claims)) {
      event.locals.user = userFromClaims(claims);
      break;
    }
  }

  if (!event.locals.user && refreshToken) {
    const tokens = await serverRefresh(event, refreshToken);
    if (tokens) {
      setCookieFromTokens(event, tokens, remember, "account");
      event.locals.accessToken = tokens.access_token;
      event.locals.accountAccessToken = tokens.access_token;
      event.locals.refreshToken = tokens.refresh_token;

      const claims = decodeJwtClaims(tokens.access_token);
      event.locals.user = userFromClaims(claims);
    }
  }

  return resolve(event);
};

export const handle = sequence(Sentry.sentryHandle(), sessionHandle);
export const handleError = Sentry.handleErrorWithSentry();
