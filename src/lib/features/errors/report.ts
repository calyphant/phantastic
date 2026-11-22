import * as Sentry from "@sentry/sveltekit";
import { isApiError } from "#lib/api/index.ts";
import { redactUrl } from "#lib/sentry-scrub.ts";

export interface SwallowedContext {
  /** The feature area, such as `schema` or `tables`. */
  area: string;
  /** What was being done, such as `load-columns`. A fixed name, never user input. */
  action: string;
}

/**
 * Report an error a view handles without rethrowing, so the failure stays observable (C47).
 *
 * An `ApiError`'s message and detail can echo what was sent (a constraint violation names the
 * value, a SQL error quotes the statement), and `beforeSend` does not scrub exception text. So
 * only its status, code and request id are sent (C8, C9). Any other error keeps its name and
 * stack, with URLs in its message redacted.
 */
export function reportSwallowed(error: unknown, context: SwallowedContext): void {
  const tags = { area: context.area, action: context.action };
  if (isApiError(error)) {
    const safe = new Error(`ApiError ${error.status} ${error.code}`);
    safe.name = "ApiError";
    Sentry.captureException(safe, {
      tags: { ...tags, status: String(error.status), code: error.code },
      extra: { requestId: error.requestId },
    });
    return;
  }
  if (error instanceof Error) {
    const safe = new Error(redactUrl(error.message));
    safe.name = error.name;
    safe.stack = error.stack && redactUrl(error.stack);
    Sentry.captureException(safe, { tags });
    return;
  }
  // A thrown non-error (a string, an object) could be anything; only its type is sent.
  Sentry.captureException(new Error(`Non-error thrown: ${typeof error}`), { tags });
}
