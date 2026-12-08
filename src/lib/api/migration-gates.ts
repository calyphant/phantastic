import { isApiError, toApiError, type ApiError } from "./errors";

// The gate inputs and the raw answer shared by every migrations write that runs SQL on a target:
// apply, apply all, rollback, rollback-to, rewind apply and promotion apply (Phase 6 D10 to D14).

/**
 * An answer as sent: the success body with its status (`200` or `202`), or the refusal. Read by
 * `applyAnswer`, which narrows both (D10).
 */
export type RawAnswer<T> =
  { ok: true; status: number; data: T } | { ok: false; status: number; error: ApiError };

/**
 * What a gate asked for, as the person chose it. A confirmation is only ever its token, so
 * `confirmed: true` cannot be sent without one (C17, D11); a backup is one of the two choices,
 * never both (D12); a force carries its reason (D14).
 */
export interface GateInput {
  idempotencyKey: string;
  confirmToken?: string;
  backup?: { auto: true } | { id: string };
  forceReason?: string;
}

export function gatesOf(input: GateInput) {
  return {
    idempotency_key: input.idempotencyKey,
    ...(input.confirmToken ? { confirmed: true, confirm_token: input.confirmToken } : {}),
    ...(input.backup
      ? "auto" in input.backup
        ? { auto_backup: true }
        : { backup_id: input.backup.id }
      : {}),
    ...(input.forceReason?.trim()
      ? { force_apply: true, force_reason: input.forceReason.trim() }
      : {}),
  };
}

type Result<T> = { data?: T; error?: unknown; response?: Response };

export function raw<T>(result: Result<T>): RawAnswer<T> {
  const status = result.response?.status ?? 0;
  if (result.error !== undefined || result.data === undefined) {
    // The client's interceptor has already made the refusal an `ApiError`; anything else (no
    // response at all) is a network failure in the same shape.
    const error = isApiError(result.error)
      ? result.error
      : toApiError(result.error ?? null, result.response);
    return { ok: false, status, error };
  }
  return { ok: true, status, data: result.data };
}
