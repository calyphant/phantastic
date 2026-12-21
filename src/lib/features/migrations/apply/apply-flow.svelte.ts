import {
  newIdempotencyKey,
  type GateInput,
  type MigrationResponse,
  type PromotionRunResponse,
  type RawAnswer,
} from "#lib/api/index.ts";
import {
  applyAnswer,
  type ApplyAnswer,
  type ApplyChallenge,
} from "#lib/domain/migrations/apply-answer.ts";

// One flow for an apply-shaped write (Phase 6 task 27): a row's Apply and Retry, Apply all (task
// 33), and promotion Apply when it lands. It holds the intent's idempotency key, sends one request at a
// time, and turns each answer into the next step the person sees: confirm (D11), back up (D12),
// force (D14), a reason with what to do next (D10), queued (D13) or done. Every resend keeps the
// key and the gates already given; a token is sent once. Nothing is retried without the person
// pressing a button (C14), and the flow decides nothing the server did not say.

type Blocked = Extract<ApplyAnswer, { kind: "blocked" }>;
type Refused = Extract<
  ApplyAnswer,
  { kind: "role" | "access" | "refused" | "rollback_to_not_allowed" }
>;

export type FlowStep =
  | { kind: "ready" }
  | { kind: "sending" }
  /**
   * The server issued a token: `ConfirmTokenDialog` asks, then `confirm(token)` resends.
   * `renewed` when it answered a send that carried a token: for Apply all, the pending set changed
   * before the retry and the new token covers the new set (D11).
   */
  | { kind: "confirm"; challenge: ApplyChallenge; renewed: boolean }
  /** Confirmation is needed but no token came (the token store was unreachable): Try again. */
  | { kind: "confirm_unavailable"; message: string }
  /** A backup is needed: back up first, or pick one. `tooOld` when the picked one was refused. */
  | { kind: "backup"; message: string; tooOld: boolean }
  /** Any other gate, with the server's reason and its next actions. */
  | { kind: "blocked"; answer: Blocked }
  /** `202`: the job passed every gate; the outcome arrives as a frame. */
  | { kind: "queued"; taskId: string; count: number | null }
  /** The answer said it applied: the rows to write into the cache. */
  | { kind: "applied"; rows: MigrationResponse[] }
  /** Promotion apply's `200`: the run itself, for the wizard to re-read (D27). */
  | { kind: "promotion_run"; run: PromotionRunResponse }
  /** A registry answer: the migration is read again by its id. */
  | { kind: "registered"; migrationId: string | null }
  /** The queued job finished with an error, in the server's words. */
  | { kind: "failed"; message: string }
  /** The key is spent or the state moved on: the person confirms again with a new key (D15). */
  | { kind: "stale_key"; message: string }
  | { kind: "refused"; answer: Refused };

const CONFIRM_CODES = new Set([
  "CONFIRMATION_REQUIRED",
  "CONFIRMATION_INVALID",
  "CONFIRMATION_UNAVAILABLE",
]);
const BACKUP_CODES = new Set(["BACKUP_REQUIRED", "BACKUP_TOO_OLD"]);

/** The step an answer leads to. Pure: the class below only holds state around it. */
function stepOf(answer: ApplyAnswer): FlowStep {
  switch (answer.kind) {
    case "applied":
      return { kind: "applied", rows: answer.rows };
    case "promotion_run":
      return { kind: "promotion_run", run: answer.run };
    case "registry":
      return answer.challenge
        ? { kind: "confirm", challenge: answer.challenge, renewed: false }
        : { kind: "registered", migrationId: answer.migrationId };
    case "queued":
      return { kind: "queued", taskId: answer.taskId, count: answer.count };
    case "blocked": {
      if (answer.challenge) return { kind: "confirm", challenge: answer.challenge, renewed: false };
      if (CONFIRM_CODES.has(answer.code)) {
        return { kind: "confirm_unavailable", message: answer.message };
      }
      if (
        BACKUP_CODES.has(answer.code) ||
        answer.nextActions.some((action) => action.effect === "backup")
      ) {
        return {
          kind: "backup",
          message: answer.message,
          tooOld: answer.code === "BACKUP_TOO_OLD",
        };
      }
      return { kind: "blocked", answer };
    }
    case "stale_key":
      return { kind: "stale_key", message: answer.message };
    default:
      return { kind: "refused", answer };
  }
}

export type BackupChoice = { auto: true } | { id: string };

export interface ApplyFlowOptions {
  /** Send the write with these gates. The flow passes its key; the sender adds the rest. */
  send: (gates: GateInput, signal: AbortSignal) => Promise<RawAnswer<unknown>>;
  /** Called with each step that ends the intent, to patch rows or refetch one. */
  onSettled?: (step: FlowStep) => void;
}

const SETTLED = new Set<FlowStep["kind"]>(["applied", "registered", "queued", "promotion_run"]);

export class ApplyFlow {
  #step = $state.raw<FlowStep>({ kind: "ready" });
  #key = newIdempotencyKey();
  #backup: BackupChoice | null = null;
  #forceReason: string | null = null;
  #controller: AbortController | null = null;
  readonly #options: ApplyFlowOptions;

  constructor(options: ApplyFlowOptions) {
    this.#options = options;
  }

  get step(): FlowStep {
    return this.#step;
  }

  get busy(): boolean {
    return this.#step.kind === "sending";
  }

  /** Whether a force reason has been given in this intent (D14). */
  get forcing(): boolean {
    return this.#forceReason !== null;
  }

  /** The first send of the intent. */
  start(): Promise<void> {
    return this.#send();
  }

  /** Resend with the confirmation token, once (D11). */
  confirm(token: string, signal?: AbortSignal): Promise<void> {
    return this.#send(token, signal);
  }

  /** Resend with no token: to get a fresh challenge after one expired, or after Try again. */
  tryAgain(): Promise<void> {
    return this.#send();
  }

  /** Resend with the backup the person chose (D12): `auto_backup` or `backup_id`, never both. */
  useBackup(choice: BackupChoice): Promise<void> {
    this.#backup = choice;
    return this.#send();
  }

  /** Resend as a force apply with its reason (D14); only offered after a refusal. */
  force(reason: string): Promise<void> {
    const trimmed = reason.trim();
    if (trimmed.length < 1 || trimmed.length > 2000) return Promise.resolve();
    this.#forceReason = trimmed;
    return this.#send();
  }

  /** The key was stale: start over with a new key and no gates, when the person asks (D15). */
  restart(): Promise<void> {
    this.#key = newIdempotencyKey();
    this.#backup = null;
    this.#forceReason = null;
    return this.#send();
  }

  /** A frame finished the queued job; for Apply all, the last of its set or the first failure. */
  finish(outcome: { applied: true } | { applied: false; message: string }): void {
    if (this.#step.kind !== "queued") return;
    this.#step = outcome.applied
      ? { kind: "applied", rows: [] }
      : { kind: "failed", message: outcome.message };
  }

  /** The panel closed: stop a request in flight. A sent write is the server's to finish. */
  cancel(): void {
    this.#controller?.abort();
    this.#controller = null;
    if (this.#step.kind === "sending") this.#step = { kind: "ready" };
  }

  /** The confirm dialog closed without sending: return to ready, keeping the key and gates. */
  dismiss(): void {
    if (this.#step.kind === "confirm") this.#step = { kind: "ready" };
  }

  async #send(token?: string, outer?: AbortSignal): Promise<void> {
    // One flight at a time: a second click while a request is out sends nothing.
    if (this.#step.kind === "sending") return;
    const controller = new AbortController();
    this.#controller = controller;
    const abort = () => controller.abort();
    outer?.addEventListener("abort", abort, { once: true });
    this.#step = { kind: "sending" };
    try {
      const gates: GateInput = {
        idempotencyKey: this.#key,
        ...(token ? { confirmToken: token } : {}),
        ...(this.#backup ? { backup: this.#backup } : {}),
        ...(this.#forceReason ? { forceReason: this.#forceReason } : {}),
      };
      const raw = await this.#options.send(gates, controller.signal);
      if (controller.signal.aborted) return;
      let step = stepOf(applyAnswer(raw, Date.now()));
      if (step.kind === "confirm" && token) step = { ...step, renewed: true };
      // A refused backup choice is not kept: the picker asks again.
      if (step.kind === "backup") this.#backup = null;
      this.#step = step;
      if (SETTLED.has(step.kind)) this.#options.onSettled?.(step);
    } finally {
      outer?.removeEventListener("abort", abort);
      if (this.#controller === controller) this.#controller = null;
      if (controller.signal.aborted && this.#step.kind === "sending")
        this.#step = { kind: "ready" };
    }
  }
}
