import * as Sentry from "@sentry/sveltekit";
import { APP_ENV, SENTRY_DSN } from "#lib/env.ts";
import { scrubbing } from "#lib/sentry-scrub.ts";

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: APP_ENV,
    enabled: APP_ENV === "production",
    tracesSampleRate: 0.1,
    ...scrubbing,
  });
}

export const handleError = Sentry.handleErrorWithSentry();
