import { isApiError } from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";

// What a failed auth call means to the person. The server's own text is never shown (F4); an
// answer is classified by status, by `code` for a 403, and otherwise by the exact `detail` string
// the route docs name.
// Credential failures all read the same (C11).

export type AuthOutcome =
  | { kind: "credentials" }
  | { kind: "pending-verification" }
  | { kind: "inactive" }
  | { kind: "rate-limited"; retryAfter: number | null }
  | { kind: "unavailable" }
  | { kind: "network" }
  | { kind: "invalid-link" }
  | { kind: "already-verified" }
  | { kind: "in-progress" }
  | { kind: "fields" }
  | { kind: "failed" };

/** What an action returns to its page in the superforms `message`. */
export type FormMessage =
  | { kind: "sent" }
  | { kind: "done" }
  /** A staff member viewing as this person tried a write; nothing was sent (D7). */
  | { kind: "read-only" }
  | AuthOutcome;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

export function outcomeOf(error: unknown): AuthOutcome {
  if (!isApiError(error)) return { kind: "failed" };
  const { status, detail } = error;
  if (status === 0) return { kind: "network" };
  if (status === 429) return { kind: "rate-limited", retryAfter: error.retryAfter };
  if (status === 503) return { kind: "unavailable" };
  if (status === 401) return { kind: "credentials" };
  if (status === 403) {
    // Every 403 carries a `code` (openapi.json `ForbiddenErrorResponse`); its `detail` is an
    // object, so the account state is read from the code and never from the message.
    switch (error.code) {
      case "ACCOUNT_PENDING_VERIFICATION":
      case "ACCOUNT_NOT_VERIFIED":
        return { kind: "pending-verification" };
      case "ACCOUNT_INACTIVE":
        return { kind: "inactive" };
      default:
        return { kind: "failed" };
    }
  }
  if (status === 409) return { kind: "in-progress" };
  if (status === 400) {
    return text(detail).startsWith("Account already exists")
      ? { kind: "already-verified" }
      : { kind: "invalid-link" };
  }
  if (status === 422) return { kind: "fields" };
  return { kind: "failed" };
}

/** The sentence for an outcome that has one; `null` for the kinds a page words itself. */
export function outcomeText(outcome: FormMessage): string | null {
  switch (outcome.kind) {
    case "credentials":
      return m.auth_out_credentials();
    case "rate-limited":
      return outcome.retryAfter
        ? m.auth_out_rate_seconds({ seconds: outcome.retryAfter })
        : m.auth_out_rate();
    case "unavailable":
      return m.auth_out_unavailable();
    case "network":
      return m.error_network();
    case "inactive":
      return m.auth_out_inactive();
    case "in-progress":
      return m.auth_verify_in_progress();
    case "fields":
      return m.auth_out_fix_fields();
    case "failed":
      return m.auth_out_failed();
    case "read-only":
      return m.access_impersonation();
    default:
      return null;
  }
}
