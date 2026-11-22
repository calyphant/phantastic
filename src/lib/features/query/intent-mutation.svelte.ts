import { createMutation, type QueryClient } from "@tanstack/svelte-query";
import { newIdempotencyKey } from "#lib/api/index.ts";

/** What the request function is given for one submission. */
export interface Intent {
  /** The submission's key, the same on a retry of it. `undefined` for a non-idempotent route. */
  idempotencyKey: string | undefined;
}

export interface IntentMutationOptions<TData, TVars> {
  /**
   * The route takes an `Idempotency-Key` and documents a replay as safe. Only then is a key made
   * and a retry offered (C14, C49).
   */
  idempotent: boolean;
  onSuccess?: (data: TData, vars: TVars) => unknown;
  /** For a spec or a tree without the provider; otherwise the client from context. */
  queryClient?: () => QueryClient;
}

export interface IntentMutation<TData, TVars> {
  /** True while a submission is in flight; disable the submit control on it. */
  readonly pending: boolean;
  readonly data: TData | undefined;
  readonly error: unknown;
  /** True when the last submission failed, the route is idempotent and it has not been retried. */
  readonly canRetry: boolean;
  /**
   * A new intent with a new key. While one is in flight, the same promise comes back and nothing
   * is sent, so a double click submits once.
   */
  submit(vars: TVars): Promise<TData>;
  /** The failed intent again, with its key, once. Rejects when `canRetry` is false. */
  retry(): Promise<TData>;
  reset(): void;
}

interface Attempt<TVars> {
  vars: TVars;
  key: string | undefined;
  retried: boolean;
}

/**
 * A mutation guarded for one flight per intent. It never retries by itself (the client's default
 * is `retry: 0`, and it is pinned here too); the person retries an idempotent one, once.
 */
export function createIntentMutation<TData, TVars = void>(
  fn: (vars: TVars, intent: Intent) => Promise<TData>,
  options: IntentMutationOptions<TData, TVars>
): IntentMutation<TData, TVars> {
  const mutation = createMutation<TData, unknown, { vars: TVars; key: string | undefined }>(
    () => ({
      mutationFn: ({ vars, key }) => fn(vars, { idempotencyKey: key }),
      retry: 0,
      onSuccess: (data, { vars }) => options.onSuccess?.(data, vars),
    }),
    options.queryClient
  );

  let attempt = $state<Attempt<TVars> | null>(null);
  let failed = $state(false);
  // Its own flag, set in the same tick as the click: the observer's `isPending` is batched and
  // would leave the button enabled for a moment.
  let pending = $state(false);
  let data = $state<TData | undefined>(undefined);
  let error = $state<unknown>(undefined);
  let flight: Promise<TData> | null = null;

  function send(next: Attempt<TVars>): Promise<TData> {
    attempt = next;
    failed = false;
    pending = true;
    error = undefined;
    const sent = mutation.mutateAsync({ vars: next.vars, key: next.key });
    flight = sent;
    sent.then(
      (value) => {
        if (settle(sent)) data = value;
      },
      (reason: unknown) => {
        if (settle(sent)) {
          failed = true;
          error = reason;
        }
      }
    );
    return sent;
  }

  /** Ends the flight if `sent` is still the current one; a stale settle changes nothing. */
  function settle(sent: Promise<TData>): boolean {
    if (flight !== sent) return false;
    flight = null;
    pending = false;
    return true;
  }

  return {
    get pending() {
      return pending;
    },
    get data() {
      return data;
    },
    get error() {
      return error;
    },
    get canRetry() {
      return options.idempotent && failed && attempt !== null && !attempt.retried;
    },
    submit(vars) {
      if (flight) return flight;
      return send({
        vars,
        key: options.idempotent ? newIdempotencyKey() : undefined,
        retried: false,
      });
    },
    retry() {
      if (flight) return flight;
      if (!this.canRetry || !attempt) {
        return Promise.reject(new Error("This submission cannot be retried."));
      }
      return send({ ...attempt, retried: true });
    },
    reset() {
      if (flight) return;
      attempt = null;
      failed = false;
      data = undefined;
      error = undefined;
      mutation.reset();
    },
  };
}
