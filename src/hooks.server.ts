import { sequence, type Handle } from "@sveltejs/kit/hooks";
import {
  handleErrorWithSentry,
  initCloudflareSentryHandle,
  isInitialized,
} from "@sentry/sveltekit";
import { APP_ENV, SENTRY_DSN } from "#lib/env.ts";
import { scrubbing } from "#lib/sentry-scrub.ts";
import { Session } from "#lib/server/session.ts";
import { paraglideMiddleware } from "./paraglide/server";

// A hot reload re-runs this module while the Sentry client survives, so a second init() would
// replace it. No DSN means no Sentry at all.
const sentry: Handle =
  !SENTRY_DSN || isInitialized()
    ? ({ event, resolve }) => resolve(event)
    : initCloudflareSentryHandle({
        dsn: SENTRY_DSN,
        environment: APP_ENV,
        enabled: APP_ENV === "production",
        tracesSampleRate: 0.1,
        ...scrubbing,
      });

const localize: Handle = ({ event, resolve }) =>
  paraglideMiddleware(event.request, ({ locale }) =>
    resolve(event, {
      transformPageChunk: ({ html }) => html.replace("%paraglide.lang%", locale),
    })
  );

// Tokens stay in httpOnly cookies. The session is lazy: a request that never calls the API never
// refreshes anything.
const auth: Handle = ({ event, resolve }) => {
  event.locals.session = new Session(event.cookies, event.fetch);
  return resolve(event);
};

export const handle = sequence(sentry, auth, localize);
export const handleError = handleErrorWithSentry();
