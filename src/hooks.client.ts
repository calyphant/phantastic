// src/hooks.client.ts
import * as Sentry from "@sentry/sveltekit";
import { PUBLIC_APP_ENV, PUBLIC_SENTRY_DSN } from "$app/env/public";

if (PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: PUBLIC_SENTRY_DSN,
    environment: PUBLIC_APP_ENV,
    tracesSampleRate: 0.1,
    enabled: PUBLIC_APP_ENV === "production",
  });
}
