import type { Breadcrumb, ErrorEvent, Event, init } from "@sentry/sveltekit";

// The package does not export this type by name.
export type TransactionEvent = Parameters<
  NonNullable<NonNullable<Parameters<typeof init>[0]>["beforeSendTransaction"]>
>[0];

/**
 * What must never reach Sentry (C8, C9): tokens, share and invite links, cookies, and anything a
 * request or response carried, which here can be SQL, table rows, AI prompts or the card fields a
 * checkout sends through our proxy. These run on every event, breadcrumb and trace before it
 * leaves, in the browser and on the server.
 */

const REDACTED = "[redacted]";

/** Path segments that are followed by a bearer secret. */
const SECRET_AFTER = /\/(share|share-links|invite|invites)\/[^/?#\s]+/gi;

/**
 * A URL that is safe to record: no query string or fragment (verification, reset and socket URLs
 * carry tokens there) and no share or invite token in the path. Works on any text holding URLs.
 */
export function redactUrl(text: string): string {
  return text.replace(/[?#][^\s"'<>)]*/g, "").replace(SECRET_AFTER, `/$1/${REDACTED}`);
}

const SAFE_HEADERS = new Set(["accept", "accept-language", "content-type", "user-agent"]);

const URL_KEYS = new Set(["url", "from", "to", "http.url", "url.full", "http.target", "url.path"]);
/** Span and breadcrumb fields that hold a request or response payload, or the query string. */
const PAYLOAD_KEYS = /body|payload|cookie|authorization|query|^input$|^data$/i;

function scrubRecord(data: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (PAYLOAD_KEYS.test(key)) continue;
    clean[key] = URL_KEYS.has(key) && typeof value === "string" ? redactUrl(value) : value;
  }
  return clean;
}

function scrubCommon<T extends Event>(event: T): T {
  if (event.request) {
    const { url, method, headers } = event.request;
    event.request = {
      method,
      url: url ? redactUrl(url) : url,
      headers:
        headers &&
        Object.fromEntries(
          Object.entries(headers).filter(([name]) => SAFE_HEADERS.has(name.toLowerCase()))
        ),
    };
  }
  // The internal id is enough to find the person; email, name and IP stay out.
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  if (event.transaction) event.transaction = redactUrl(event.transaction);
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.flatMap((crumb) => scrubBreadcrumb(crumb) ?? []);
  }
  return event;
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  return scrubCommon(event);
}

export function scrubTransaction(event: TransactionEvent): TransactionEvent {
  scrubCommon(event);
  for (const span of event.spans ?? []) {
    if (span.description) span.description = redactUrl(span.description);
    if (span.data) span.data = scrubRecord(span.data) as typeof span.data;
  }
  const trace = event.contexts?.trace;
  if (trace?.data) trace.data = scrubRecord(trace.data) as typeof trace.data;
  return event;
}

/**
 * Console output is dropped whole: a logged value can be a result row or a prompt, and nothing
 * here can tell. Requests and navigations keep their method, status and redacted URL.
 */
export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (crumb.category === "console") return null;
  return {
    ...crumb,
    message: crumb.message ? redactUrl(crumb.message) : crumb.message,
    data: crumb.data ? scrubRecord(crumb.data) : crumb.data,
  };
}

/** The options both Sentry clients share, so neither can be configured without the scrubbing. */
export const scrubbing = {
  sendDefaultPii: false,
  beforeSend: scrubEvent,
  beforeSendTransaction: scrubTransaction,
  beforeBreadcrumb: scrubBreadcrumb,
} as const;
