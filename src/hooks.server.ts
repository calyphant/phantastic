// src/hooks.server.ts
import * as Sentry from "@sentry/sveltekit";
import { sequence } from "@sveltejs/kit/hooks";
import type { Handle } from "@sveltejs/kit";
import { decodeJwtClaims, isTokenExpired } from "$lib/utils/jwt.js";

const dsn = import.meta.env.PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: import.meta.env.PUBLIC_APP_ENV ?? "development",
    tracesSampleRate: 0.1,
    enabled: import.meta.env.PUBLIC_APP_ENV === "production",
  });
}

const sessionHandle: Handle = async ({ event, resolve }) => {
  const accessToken = event.cookies.get("caly_access") ?? null;
  const accountAccessToken = event.cookies.get("caly_account_access") ?? null;
  const refreshToken = event.cookies.get("caly_refresh") ?? null;

  event.locals.accessToken = accessToken;
  event.locals.accountAccessToken = accountAccessToken;
  event.locals.refreshToken = refreshToken;
  event.locals.user = null;

  const tokenCandidates = [accessToken, accountAccessToken];
  for (const token of tokenCandidates) {
    if (!token) continue;
    const claims = decodeJwtClaims(token);

    // Only populate locals if the token is valid AND not expired.
    // If expired, locals.user remains null, forcing a redirect to login,
    // where the client or a dedicated route can attempt a refresh token exchange.
    if (claims && !isTokenExpired(claims)) {
      event.locals.user = {
        id: claims.sub,
        email: claims.email ?? "",
        full_name: null, // JWT claims typically omit this; fetch on-demand if needed
        tier: claims.tier ?? "explorer",
        is_superadmin: claims.is_superadmin ?? false,
      };
      break;
    }
  }

  return resolve(event);
};

export const handle = sequence(Sentry.sentryHandle(), sessionHandle);
export const handleError = Sentry.handleErrorWithSentry();
