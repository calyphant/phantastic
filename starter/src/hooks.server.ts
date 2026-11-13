import { sequence, type Handle } from "@sveltejs/kit/hooks";
import {
  handleErrorWithSentry,
  initCloudflareSentryHandle,
  isInitialized,
} from "@sentry/sveltekit";
import { PUBLIC_APP_ENV, PUBLIC_SENTRY_DSN } from "$app/env/public";
import { paraglideMiddleware } from "./paraglide/server";

// A hot reload re-runs this module while the Sentry client survives, so a second init() would
// replace it. No DSN means no Sentry at all.
const sentry: Handle =
  !PUBLIC_SENTRY_DSN || isInitialized()
    ? ({ event, resolve }) => resolve(event)
    : initCloudflareSentryHandle({
        dsn: PUBLIC_SENTRY_DSN,
        environment: PUBLIC_APP_ENV,
        enabled: PUBLIC_APP_ENV === "production",
        tracesSampleRate: 0.1,
      });

const localize: Handle = ({ event, resolve }) =>
  paraglideMiddleware(event.request, ({ locale }) =>
    resolve(event, {
      transformPageChunk: ({ html }) => html.replace("%paraglide.lang%", locale),
    })
  );

export const handle = sequence(sentry, localize);
export const handleError = handleErrorWithSentry();
