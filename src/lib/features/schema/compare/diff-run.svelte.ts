import { isApiError, type DiffJobResponse, type DiffResult } from "#lib/api/index.ts";
import { createPoll, type Poll } from "#lib/features/realtime/poll.svelte.ts";

// One Compare run (Phase 5 task 77, D28). Every source starts a job that answers `202`; the job
// is read through `createPoll` every 2.5 seconds, paused while the tab is hidden, until the
// server settles it or 5 minutes pass. The four diff routes share 5 calls a minute, so a `429`
// pauses Compare on every tab for `Retry-After`; the page holds one run for all three tabs.

export const DIFF_INTERVAL_MS = 2_500;
export const DIFF_DEADLINE_MS = 5 * 60_000;
/** `POST /diff-migration` reads at most this much `up_sql` (D29). */
export const MAX_UP_SQL = 250_000;
/** How long Compare waits after a `429` that names no `Retry-After`. */
const DEFAULT_PAUSE_MS = 60_000;

export type DiffSource = "connection" | "sql" | "backup";

export type DiffRunState =
  | { status: "idle" }
  | { status: "running"; source: DiffSource }
  /** `partial` is the job's `error` on a completed job: some objects could not be compared. */
  | { status: "done"; source: DiffSource; result: DiffResult; partial: string | null }
  /** The job failed, with the server's fixed `error`, or the start was refused. */
  | { status: "failed"; source: DiffSource; error: unknown; message: string | null }
  /** A `413`: the backup file, or its schema block, is too large to read. */
  | { status: "too_large"; source: DiffSource }
  /** The server ended the job at the plan's time limit, or our deadline passed first. */
  | { status: "timeout"; source: DiffSource }
  /** A `404` on a job just created: the server no longer has it. */
  | { status: "expired_job"; source: DiffSource };

type Read = (jobId: string, signal: AbortSignal) => Promise<DiffJobResponse>;
type Begin = (signal: AbortSignal) => Promise<DiffJobResponse>;

const settled = (job: DiffJobResponse) =>
  job.status === "COMPLETED" || job.status === "FAILED" || job.status === "TIMEOUT";

export class DiffRun {
  #phase = $state<"idle" | "starting" | "polling" | "refused">("idle");
  #source = $state<DiffSource>("connection");
  #poll = $state.raw<Poll<DiffJobResponse> | null>(null);
  #refusal = $state.raw<unknown>(null);
  #pausedUntil = $state<number | null>(null);
  #pauseTimer: ReturnType<typeof setTimeout> | null = null;
  #controller: AbortController | null = null;
  #stopPoll: (() => void) | null = null;
  readonly #read: Read;
  readonly #now: () => number;

  constructor(read: Read, options: { now?: () => number } = {}) {
    this.#read = read;
    this.#now = options.now ?? Date.now;
  }

  /** While a `429` holds Compare back on every tab: until when, in epoch milliseconds. */
  get pausedUntil(): number | null {
    return this.#pausedUntil;
  }

  get busy(): boolean {
    return this.state.status === "running";
  }

  get state(): DiffRunState {
    const source = this.#source;
    switch (this.#phase) {
      case "idle":
        return { status: "idle" };
      case "starting":
        return { status: "running", source };
      case "refused":
        return this.#fromError(this.#refusal, source);
      case "polling":
        return this.#fromPoll(source);
    }
  }

  #fromError(error: unknown, source: DiffSource): DiffRunState {
    if (isApiError(error) && error.status === 413) return { status: "too_large", source };
    return { status: "failed", source, error, message: null };
  }

  #fromPoll(source: DiffSource): DiffRunState {
    const poll = this.#poll;
    if (!poll) return { status: "idle" };
    switch (poll.state) {
      case "idle":
      case "running":
        return { status: "running", source };
      case "gave-up":
        return { status: "timeout", source };
      case "failed":
        return isApiError(poll.error) && poll.error.status === 404
          ? { status: "expired_job", source }
          : { status: "failed", source, error: poll.error, message: null };
      case "done": {
        const job = poll.value;
        if (job?.status === "COMPLETED" && job.result) {
          return { status: "done", source, result: job.result, partial: job.error };
        }
        if (job?.status === "TIMEOUT") return { status: "timeout", source };
        return { status: "failed", source, error: null, message: job?.error ?? null };
      }
    }
  }

  /** Start a job from one source; a run in progress is abandoned first. */
  async start(source: DiffSource, begin: Begin): Promise<void> {
    if (this.#pausedUntil !== null) return;
    this.#teardown();
    const controller = new AbortController();
    this.#controller = controller;
    this.#source = source;
    this.#phase = "starting";
    let job: DiffJobResponse;
    try {
      job = await begin(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      this.#controller = null;
      if (isApiError(error) && error.status === 429) this.#pause(error.retryAfter);
      this.#refusal = error;
      this.#phase = "refused";
      return;
    }
    if (controller.signal.aborted) return;
    this.#controller = null;
    const poll = createPoll<DiffJobResponse>((signal) => this.#read(job.job_id, signal), {
      intervalMs: DIFF_INTERVAL_MS,
      deadlineMs: DIFF_DEADLINE_MS,
      isDone: settled,
      now: this.#now,
    });
    // A job that answers already settled needs no read.
    if (settled(job)) {
      poll.value = job;
      poll.state = "done";
    } else {
      this.#stopPoll = poll.start();
    }
    this.#poll = poll;
    this.#phase = "polling";
  }

  /** Back to the empty form, such as after "Compare again". */
  reset(): void {
    this.#teardown();
    this.#phase = "idle";
  }

  /** Stop every timer and request; called when the page is left. */
  destroy(): void {
    this.#teardown();
    if (this.#pauseTimer) clearTimeout(this.#pauseTimer);
    this.#pauseTimer = null;
  }

  #pause(retryAfter: number | null): void {
    const ms = retryAfter !== null && retryAfter > 0 ? retryAfter * 1000 : DEFAULT_PAUSE_MS;
    this.#pausedUntil = this.#now() + ms;
    if (this.#pauseTimer) clearTimeout(this.#pauseTimer);
    this.#pauseTimer = setTimeout(() => {
      this.#pausedUntil = null;
      this.#pauseTimer = null;
    }, ms);
  }

  #teardown(): void {
    this.#controller?.abort();
    this.#controller = null;
    this.#stopPoll?.();
    this.#stopPoll = null;
    this.#poll = null;
    this.#refusal = null;
  }
}
