// src/hooks.client.ts
import * as Sentry from "@sentry/sveltekit";

const dsn = import.meta.env.PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: import.meta.env.PUBLIC_APP_ENV ?? "development",
    tracesSampleRate: 0.1,
    enabled: import.meta.env.PUBLIC_APP_ENV === "production",
  });
}
