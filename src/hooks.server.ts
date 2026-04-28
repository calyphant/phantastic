import * as Sentry from "@sentry/sveltekit";
import { sequence } from "@sveltejs/kit/hooks";
import type { Handle } from "@sveltejs/kit";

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
  event.locals.accessToken = event.cookies.get("caly_access") ?? null;
  event.locals.refreshToken = event.cookies.get("caly_refresh") ?? null;
  event.locals.user = null;
  return resolve(event);
};

export const handle = sequence(Sentry.sentryHandle(), sessionHandle);
export const handleError = Sentry.handleErrorWithSentry();
