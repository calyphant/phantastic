export interface MigrationIdempotentSubmitAttempt {
  readonly scope: string;
  readonly attemptId: string;
  readonly idempotencyKey: string;
  readonly retry: boolean;
}

export interface MigrationIdempotentSubmitGuardOptions {
  readonly createKey?: () => string;
}

export class MigrationIdempotentSubmitGuard {
  readonly #createKey: () => string;
  readonly #inFlight: Record<string, MigrationIdempotentSubmitAttempt | undefined> = {};
  readonly #retryKeys: Record<string, string | undefined> = {};

  constructor(options: MigrationIdempotentSubmitGuardOptions = {}) {
    this.#createKey = options.createKey ?? createUuidKey;
  }

  begin(scope: string, attemptId: string): MigrationIdempotentSubmitAttempt | null {
    const active = this.#inFlight[scope];
    if (active) return null;

    const retryKey = this.#retryKeys[scope];
    const attempt = {
      scope,
      attemptId,
      idempotencyKey: retryKey ?? this.#createKey(),
      retry: retryKey !== undefined,
    } satisfies MigrationIdempotentSubmitAttempt;
    this.#inFlight[scope] = attempt;
    return attempt;
  }

  failForRetry(attempt: MigrationIdempotentSubmitAttempt): void {
    if (this.#inFlight[attempt.scope]?.attemptId !== attempt.attemptId) return;
    this.#retryKeys[attempt.scope] = attempt.idempotencyKey;
    delete this.#inFlight[attempt.scope];
  }

  succeed(attempt: MigrationIdempotentSubmitAttempt): void {
    this.#clear(attempt);
  }

  cancel(attempt: MigrationIdempotentSubmitAttempt): void {
    this.#clear(attempt);
  }

  isBlocked(scope: string): boolean {
    return this.#inFlight[scope] !== undefined;
  }

  #clear(attempt: MigrationIdempotentSubmitAttempt): void {
    if (this.#inFlight[attempt.scope]?.attemptId !== attempt.attemptId) return;
    delete this.#inFlight[attempt.scope];
    delete this.#retryKeys[attempt.scope];
  }
}

function createUuidKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `migration-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
