import {
  createApplyWindow,
  deleteApplyWindow,
  migrationRefusal,
  newIdempotencyKey,
  updateApplyWindow,
  type ApplyWindowCreateRequest,
  type ApplyWindowResponse,
  type ApplyWindowUpdateRequest,
  type Client,
} from "#lib/api/index.ts";
import { RISK_LEVELS } from "#lib/domain/migrations/vocab.ts";
import { windowTimeProblem } from "#lib/domain/migrations/windows.ts";
import { browserZone } from "#lib/domain/values/zone.ts";
import { m } from "#paraglide/messages.js";
import { SvelteSet } from "svelte/reactivity";

// The apply-window editor (Phase 6 task 52, D21): one idempotency key per intent, kept across a
// resend and renewed only after a success (C14, C49). Equal times are refused before anything is
// sent; a workspace scope asks for confirmation first, in the component, because it applies to
// every connection. A `GOVERNANCE_POLICY_MALFORMED` refusal is worded as such, never as a bare
// code. A second click while a save is out does nothing; leaving the page aborts it.

export type WindowScope = "connection" | "workspace";

const toInputTime = (time: string): string => time.slice(0, 5);
const toWireTime = (time: string): string => `${time}:00`;

export class WindowEditor {
  name = $state("");
  days = new SvelteSet<number>([0]);
  start = $state("02:00");
  end = $state("06:00");
  timezone = $state(browserZone());
  risks = new SvelteSet<string>();
  isActive = $state(true);
  scope: WindowScope = $state("connection");
  sending = $state(false);
  problem = $state<string | null>(null);
  saved = $state(false);
  deleted = $state(false);

  #key = newIdempotencyKey();
  #controller: AbortController | null = null;
  readonly editing: ApplyWindowResponse | null;

  constructor(existing: ApplyWindowResponse | null) {
    this.editing = existing;
    if (existing) {
      this.name = existing.name;
      this.days = new SvelteSet(existing.days_of_week);
      this.start = toInputTime(existing.start_time);
      this.end = toInputTime(existing.end_time);
      this.timezone = existing.timezone;
      this.risks = new SvelteSet(existing.applies_to_risk_levels);
      this.isActive = existing.is_active;
      this.scope = existing.connection_id === null ? "workspace" : "connection";
    }
  }

  /** A validation failure, or null when the draft can be sent. */
  get validationProblem(): string | null {
    const length = this.name.trim().length;
    if (length < 1 || length > 120) return m.governance_window_name();
    if (this.days.size < 1) return m.governance_window_no_days();
    return windowTimeProblem(this.start, this.end);
  }

  get canSave(): boolean {
    return !this.sending && this.validationProblem === null;
  }

  get timezones(): string[] {
    return Intl.supportedValuesOf("timeZone");
  }

  #createBody(): ApplyWindowCreateRequest {
    return {
      idempotency_key: this.#key,
      name: this.name.trim(),
      days_of_week: [...this.days].sort((a, b) => a - b),
      start_time: toWireTime(this.start),
      end_time: toWireTime(this.end),
      timezone: this.timezone,
      applies_to_risk_levels: [...this.risks] as (typeof RISK_LEVELS)[number][],
      is_active: this.isActive,
      connection_scope: this.scope,
    };
  }

  #updateBody(): ApplyWindowUpdateRequest {
    return {
      idempotency_key: this.#key,
      name: this.name.trim(),
      days_of_week: [...this.days].sort((a, b) => a - b),
      start_time: toWireTime(this.start),
      end_time: toWireTime(this.end),
      timezone: this.timezone,
      applies_to_risk_levels: [...this.risks] as (typeof RISK_LEVELS)[number][],
      is_active: this.isActive,
    };
  }

  #refusal(error: unknown): string {
    const refusal = migrationRefusal(error);
    if (refusal?.code === "GOVERNANCE_POLICY_MALFORMED") return m.governance_window_malformed();
    return refusal?.message ? refusal.message : m.governance_window_save_failed();
  }

  /** Creates or updates the window; resolves true when the page should refetch. */
  async save(client: Client, connectionId: string): Promise<boolean> {
    if (this.sending || !this.canSave) return false;
    this.sending = true;
    this.problem = null;
    const controller = new AbortController();
    this.#controller = controller;
    try {
      if (this.editing) {
        await updateApplyWindow(
          client,
          connectionId,
          this.editing.id,
          this.#updateBody(),
          controller.signal
        );
      } else {
        await createApplyWindow(client, connectionId, this.#createBody(), controller.signal);
      }
      if (controller.signal.aborted) return false;
      this.#key = newIdempotencyKey();
      this.saved = true;
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      this.problem = this.#refusal(error);
      return false;
    } finally {
      this.sending = false;
      if (this.#controller === controller) this.#controller = null;
    }
  }

  /** Deletes the window the editor holds; resolves true when the page should refetch. */
  async remove(client: Client, connectionId: string): Promise<boolean> {
    if (this.sending || !this.editing) return false;
    this.sending = true;
    this.problem = null;
    const controller = new AbortController();
    this.#controller = controller;
    try {
      await deleteApplyWindow(client, connectionId, this.editing.id, this.#key, controller.signal);
      if (controller.signal.aborted) return false;
      this.#key = newIdempotencyKey();
      this.deleted = true;
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      this.problem = this.#refusal(error);
      return false;
    } finally {
      this.sending = false;
      if (this.#controller === controller) this.#controller = null;
    }
  }

  abort(): void {
    this.#controller?.abort();
  }
}
