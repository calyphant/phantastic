import { migrationRefusal, newIdempotencyKey } from "#lib/api/index.ts";
import { approvalRefusal } from "#lib/domain/migrations/approvals.ts";
import { m } from "#paraglide/messages.js";

// One approval write (Phase 6 tasks 44 to 46): one idempotency key per intent, kept across a
// resend after a lost answer so the server replays instead of acting twice, and renewed only
// after a success. A second click while a send is out does nothing; leaving the page aborts it.

export class ApprovalSender {
  sending = $state(false);
  problem = $state<string | null>(null);
  #key = newIdempotencyKey();
  #controller: AbortController | null = null;

  /** Runs `send` once; resolves true when it succeeded and the page should refetch. */
  async run(send: (key: string, signal: AbortSignal) => Promise<unknown>): Promise<boolean> {
    if (this.sending) return false;
    this.sending = true;
    this.problem = null;
    const controller = new AbortController();
    this.#controller = controller;
    try {
      await send(this.#key, controller.signal);
      if (controller.signal.aborted) return false;
      this.#key = newIdempotencyKey();
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      const refusal = migrationRefusal(error);
      this.problem = refusal
        ? approvalRefusal(refusal.code, refusal.message || refusal.code)
        : m.error_network();
      return false;
    } finally {
      this.sending = false;
      if (this.#controller === controller) this.#controller = null;
    }
  }

  abort() {
    this.#controller?.abort();
  }
}
