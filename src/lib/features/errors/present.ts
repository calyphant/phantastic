import {
  fieldErrorsOf,
  GUEST_SESSION_ENDED,
  isApiError,
  nextActionsOf,
  roleRefusalOf,
  SESSION_ENDED,
  type ApiError,
  type NextAction,
} from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";
import { COMMON_MESSAGES, type AreaMessages } from "./messages.ts";
import { roleRefusalMessage } from "./role.ts";

// One adapter from a failure to what the person sees (foundations.md, F4). Every kind is a row
// of the F4 table; a view switches on `kind` and never on a raw status.

interface Base {
  /** For the "Details" disclosure, so support can find the request. */
  requestId: string | null;
}

export type PresentedError = Base &
  (
    | { kind: "session-ended" }
    | { kind: "forbidden"; message: string; nextActions: NextAction[] }
    | { kind: "not-found"; message: string }
    | { kind: "conflict"; code: string; message: string }
    | { kind: "too-large"; message: string }
    | {
        kind: "fields";
        /** Messages by field name, for the fields the form has. */
        fields: Record<string, string[]>;
        /** Everything the form cannot place, shown in one form-level alert. */
        form: string[];
      }
    | { kind: "rate-limited"; message: string; retryAfter: number | null }
    | {
        kind: "failed";
        message: string;
        /** Offer Retry: a read that may pass next time. A refusal or a mutation never retries. */
        retry: boolean;
        /** A mutation failed: keep the form and its draft as they are. */
        keepDraft: boolean;
      }
  );

export interface PresentOptions {
  /** A read offers Retry on a failure that may pass; a mutation keeps the draft instead (C14). */
  operation: "read" | "mutation";
  /**
   * The form's field names, as the request's dotted paths (`name`, `columns.0.type`). A 422
   * problem on one of them is placed there; the rest go to the form-level alert.
   */
  fields?: readonly string[];
}

const SESSION_CODES = new Set([SESSION_ENDED, GUEST_SESSION_ENDED]);

function messageFor(code: string, messages: AreaMessages, fallback: () => string): string {
  return (messages[code] ?? COMMON_MESSAGES[code] ?? fallback)();
}

function placeFields(error: ApiError, known: readonly string[]) {
  const fields: Record<string, string[]> = {};
  const form: string[] = [];
  for (const problem of fieldErrorsOf(error)) {
    const name = problem.path.join(".");
    if (known.includes(name)) (fields[name] ??= []).push(problem.message);
    else form.push(problem.message);
  }
  return { fields, form };
}

export function presentError(
  error: unknown,
  messages: AreaMessages,
  options: PresentOptions
): PresentedError {
  const mutation = options.operation === "mutation";
  if (!isApiError(error)) {
    // Not an answer from the API: a bug or a lost request. A read may pass on a second try.
    return {
      kind: "failed",
      message: m.error_failed(),
      retry: !mutation,
      keepDraft: mutation,
      requestId: null,
    };
  }

  const { status, code, requestId } = error;
  if (status === 401 || SESSION_CODES.has(code)) return { kind: "session-ended", requestId };

  switch (status) {
    case 403: {
      // A role refusal names the role it needs, unless the area words it itself.
      const refusal = messages[code] ? null : roleRefusalOf(error);
      return {
        kind: "forbidden",
        message: refusal
          ? roleRefusalMessage(refusal)
          : messageFor(code, messages, m.error_forbidden),
        nextActions: nextActionsOf(error),
        requestId,
      };
    }
    case 404:
      return {
        kind: "not-found",
        message: messageFor(code, messages, m.error_not_found),
        requestId,
      };
    case 409:
    case 410:
      return {
        kind: "conflict",
        code,
        message: messageFor(code, messages, m.error_conflict),
        requestId,
      };
    case 413:
      // The proxy or the platform answers this before the API, so there is no envelope to read.
      return { kind: "too-large", message: m.error_too_large(), requestId };
    case 422: {
      const placed = placeFields(error, options.fields ?? []);
      const unplaced = placed.form.length > 0 || Object.keys(placed.fields).length > 0;
      return {
        kind: "fields",
        fields: placed.fields,
        // A 422 with no field problems still says something is wrong with the form.
        form: unplaced ? placed.form : [messageFor(code, messages, m.error_invalid)],
        requestId,
      };
    }
    case 429:
      return {
        kind: "rate-limited",
        message: messageFor(code, messages, () =>
          error.retryAfter === null
            ? m.error_rate_limited()
            : m.error_rate_limited_seconds({ seconds: error.retryAfter })
        ),
        retryAfter: error.retryAfter,
        requestId,
      };
  }

  // A 5xx or a lost request may pass on a second read. Any other 4xx is the server's answer and
  // asking again gets the same one.
  const transient = status === 0 || status >= 500;
  return {
    kind: "failed",
    message: messageFor(code, messages, m.error_failed),
    retry: transient && !mutation,
    keepDraft: mutation,
    requestId,
  };
}

/** One line for a form-level notice, whatever the kind; a field error's own lines go on fields. */
export function errorText(presented: PresentedError): string {
  switch (presented.kind) {
    case "session-ended":
      return m.error_session_ended();
    case "fields":
      return presented.form.join(" ") || m.error_invalid();
    default:
      return presented.message;
  }
}
