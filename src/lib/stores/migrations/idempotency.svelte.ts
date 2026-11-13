import { newIdempotencyKey } from "#lib/utils/idempotency.ts";

/**
 * Per-attempt idempotency guard for migration mutations (surface map § 4.4.1).
 *
 * A user "attempt" spans first submit through any transport-level retries of the
 * same intent. The same key is returned for every read until the caller clears
 * on success/cancel or rotates for a new attempt, so the backend recognizes retries
 * as one operation. Keys live in memory only — nothing is persisted across sessions.
 */
export interface MigrationIdempotentSubmitGuard {
  /** Current key or null when no attempt is in progress. Reactive. */
  readonly currentKey: string | null;
  /** True while an attempt is in progress. Reactive. */
  readonly hasAttempt: boolean;
  /**
   * Return the key for the active attempt, generating one on first read.
   * Subsequent reads return the same key so retries of the same intent
   * (duplicate submit while pending, network retry after failure) share it.
   */
  keyForAttempt(): string;
  /** Discard the current key. Called on success and on user-initiated cancel. */
  clear(): void;
  /**
   * Abandon any current key and start a new attempt.
   * Use when the user has explicitly changed intent — e.g. re-opening the modal
   * after cancel, or resubmitting with a different payload after fixing a validation error.
   */
  rotate(): string;
}

export function createMigrationIdempotentSubmitGuard(
  generateKey: () => string = newIdempotencyKey
): MigrationIdempotentSubmitGuard {
  let currentKey = $state<string | null>(null);

  return {
    get currentKey() {
      return currentKey;
    },
    get hasAttempt() {
      return currentKey !== null;
    },
    keyForAttempt() {
      if (currentKey === null) currentKey = generateKey();
      return currentKey;
    },
    clear() {
      currentKey = null;
    },
    rotate() {
      currentKey = generateKey();
      return currentKey;
    },
  };
}
