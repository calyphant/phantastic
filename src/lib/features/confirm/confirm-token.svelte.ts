import {
  isApiError,
  type ConfirmationChallengeWarning,
  type ConfirmationDetail,
  type SchemaChangeApplyResponse,
  type SqlPreviewResponse,
} from "#lib/api/index.ts";

// Server-issued confirmation tokens (F8). The server decides that a change needs confirming and
// issues a single-use token; the console only carries it back once, with the same body. A token
// lives in memory only, in the dialog that asked for it: never in a URL, storage or a log (C8,
// C41), and nothing here ever prints it.

/** What a confirmation asks about, and the token that answers it. */
export interface Challenge {
  token: string;
  expiresInSeconds: number;
  /** When the answer carrying the token arrived, on `Date.now()`: the clock the expiry runs on. */
  receivedAt: number;
  /** The server's own explanation, when it sent one. */
  message: string | null;
  riskLevel: string | null;
  riskReasons: string[];
  /** Whether the token is governed by query execution (300s) or migration registry (600s). */
  governedBy?: "query" | "migration" | null;
  /** Statement classification reported by the server (`write`, `ddl`, or `unknown`). */
  statementClass?: "write" | "ddl" | "unknown" | null;
  /** Zero-based indexes of statements in a batch that triggered confirmation. */
  statementIndexes?: number[];
}

type SchemaChangeAnswer = Pick<
  SqlPreviewResponse | SchemaChangeApplyResponse,
  "dry_run" | "warnings" | "risk_level" | "risk_reasons" | "message"
>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const validToken = (token: unknown): token is string =>
  typeof token === "string" && token.length > 0;

const validLifetime = (seconds: unknown): seconds is number =>
  typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/**
 * The challenge in a schema-change submit answer. The token is only ever in the
 * `CONFIRMATION_CHALLENGE` warning (schema-editor.md, "Confirmation tokens"): it comes with
 * `CONFIRMATION_REQUIRED` the first time and, fresh, with `CONFIRMATION_INVALID` after a refused
 * one, so the warning is read on any submit answer that carries it. A preview (`dry_run: true`)
 * never yields one, and `CONFIRMATION_UNAVAILABLE` carries none.
 */
export function challengeFromSchemaChange(
  answer: SchemaChangeAnswer,
  receivedAt: number = Date.now()
): Challenge | null {
  if (answer.dry_run) return null;
  const warning = answer.warnings?.find(
    (item): item is ConfirmationChallengeWarning => item.code === "CONFIRMATION_CHALLENGE"
  );
  if (!warning || !validToken(warning.confirm_token)) return null;
  if (!validLifetime(warning.expires_in_seconds)) return null;
  return {
    token: warning.confirm_token,
    expiresInSeconds: warning.expires_in_seconds,
    receivedAt,
    message: answer.message ?? null,
    riskLevel: answer.risk_level ?? null,
    riskReasons: answer.risk_reasons ?? [],
  };
}

const CONFIRMATION_CODES = new Set<ConfirmationDetail["code"]>([
  "CONFIRMATION_REQUIRED",
  "CONFIRMATION_INVALID",
]);

/**
 * The challenge in a query's `409`: `CONFIRMATION_REQUIRED` the first time, and
 * `CONFIRMATION_INVALID` with a fresh token when the last one expired, was used or the SQL
 * changed (query.md, "Write rules and confirmation"). The token is read from `detail`.
 */
export function challengeFromQueryError(
  error: unknown,
  receivedAt: number = Date.now()
): Challenge | null {
  if (!isApiError(error) || error.status !== 409) return null;
  if (!CONFIRMATION_CODES.has(error.code as ConfirmationDetail["code"])) return null;
  const detail = error.detail;
  if (!isRecord(detail) || !validToken(detail.confirm_token)) return null;
  if (!validLifetime(detail.expires_in_seconds)) return null;
  const governedBy =
    detail.governed_by === "query" || detail.governed_by === "migration"
      ? detail.governed_by
      : null;
  const statementClass =
    detail.statement_class === "write" ||
    detail.statement_class === "ddl" ||
    detail.statement_class === "unknown"
      ? detail.statement_class
      : null;
  const statementIndexes = Array.isArray(detail.statement_indexes)
    ? detail.statement_indexes.filter(
        (n): n is number => typeof n === "number" && Number.isInteger(n)
      )
    : [];
  return {
    token: detail.confirm_token,
    expiresInSeconds: detail.expires_in_seconds,
    receivedAt,
    message: typeof detail.message === "string" ? detail.message : null,
    riskLevel: typeof detail.risk_level === "string" ? detail.risk_level : null,
    riskReasons: strings(detail.risk_reasons),
    governedBy,
    statementClass,
    statementIndexes,
  };
}

/** The part of a challenge that is safe to show: everything but the token. */
export type ChallengeView = Omit<Challenge, "token">;

/**
 * Holds one token for one question. The token leaves only through `take`, once, and only before
 * it expires; `clear` drops it (the input changed or the dialog closed) and `expire` drops it
 * when the countdown runs out. What the person is shown stays until the next question.
 */
export class ConfirmTokenHold {
  #token = $state<string | null>(null);
  #view = $state<ChallengeView | null>(null);
  #expired = $state(false);

  /** What the current question shows, without its token. */
  get view(): ChallengeView | null {
    return this.#view;
  }

  /** A token is held and may still be sent. */
  get ready(): boolean {
    return this.#token !== null;
  }

  get expired(): boolean {
    return this.#expired;
  }

  hold(challenge: Challenge): void {
    const { token, ...view } = challenge;
    this.#token = token;
    this.#view = view;
    this.#expired = false;
  }

  /** The token, once. `null` when none is held or its time is up by the clock. */
  take(now: number = Date.now()): string | null {
    const token = this.#token;
    const view = this.#view;
    this.#token = null;
    if (token === null || view === null) return null;
    if (now >= view.receivedAt + view.expiresInSeconds * 1000) {
      this.#expired = true;
      return null;
    }
    return token;
  }

  expire(): void {
    this.#token = null;
    this.#expired = true;
  }

  clear(): void {
    this.#token = null;
    this.#view = null;
    this.#expired = false;
  }
}
