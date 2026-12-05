import type { ApplyMode, GovernancePolicyResponse } from "#lib/api/index.ts";
import type { Access } from "#lib/domain/access/can.ts";
import { offeredModes, type ModeOffer } from "#lib/domain/schema-change/apply-modes.ts";
import {
  INITIAL,
  isBusy,
  transition,
  type Answer,
  type Event,
  type State,
} from "#lib/domain/schema-change/machine.ts";
import {
  challengeFromSchemaChange,
  type Challenge,
} from "#lib/features/confirm/confirm-token.svelte.ts";

// Drives the schema-change machine for one panel (schema.md, steps 2 to 5). It owns the one
// request in flight and its AbortController, builds each body from the caller's draft, and turns
// answers into machine events. The caller owns the draft, the route and what happens after
// success; the flow never builds SQL or decides risk (C1).

/** The fields the flow sets on every schema-change body. `save_as_migration` is never sent. */
export interface FlowFields {
  dry_run: boolean;
  apply_mode?: ApplyMode;
  base_schema_epoch?: number;
  confirmed?: true;
  confirm_token?: string;
}

type Policy = Pick<GovernancePolicyResponse, "review_required_risk_levels">;

/** A request body without the fields the flow owns. */
export type Draft<Body> = Omit<Body, keyof FlowFields | "save_as_migration">;

export interface FlowOptions<Body extends object> {
  /** The draft as it stands; read when a preview starts. */
  draft: () => Draft<Body>;
  /** Call the route. It throws an `ApiError` on refusal, and must honour the signal. */
  send: (body: Draft<Body> & FlowFields, signal: AbortSignal) => Promise<Answer>;
  /** The schema epoch the draft was built against, or `null` when it is not known. */
  epoch: () => number | null;
  /** `can("schema.change", ...)` for this connection. A refusal stops the flow before any request. */
  access: () => Access;
  /**
   * `can("schema.apply", ...)` for this connection. A refusal leaves preview and "Save for later"
   * open and drops the modes that run SQL now. Required: a caller that forgot it would offer
   * "Apply now" on a read-only connection (C7).
   */
  applyAccess: () => Access;
  /**
   * The governance policy: `undefined` while it loads, `null` when it could not be read (then
   * only "Save for later" is offered).
   */
  policy: () => Policy | null | undefined;
  /**
   * The route changes a policy or row-level security. Required, so every caller decides: the
   * registry always holds such a change at `security_sensitive` for review, and a caller that
   * forgot would offer "Apply now" for a change the server then blocks (schema-editor.md).
   */
  securityChange: boolean | (() => boolean);
  /** The schema moved on: refetch the object and its epoch. The flow previews again after. */
  onStale?: (currentEpoch: number | null) => Promise<void> | void;
  /** The change was applied, or registered as a migration to follow. */
  onSettled?: (state: Extract<State, { status: "applied" | "pending" }>) => void;
}

export class SchemaChangeFlow<Body extends object> {
  #options: FlowOptions<Body>;
  #state = $state<State>(INITIAL);
  #flight: AbortController | null = null;
  // The draft that was previewed: a submit sends exactly this, never a later edit.
  #previewed: Draft<Body> | null = null;
  // The challenge and when it arrived, for the dialog. Only the dialog reads the token from it.
  #challenge = $state.raw<Challenge | null>(null);
  #serverEpoch: number | null = null;
  // One automatic re-preview per person's action, so a schema that keeps moving cannot loop.
  #autoPreviewed = false;

  constructor(options: FlowOptions<Body>) {
    this.#options = options;
  }

  get state(): State {
    return this.#state;
  }

  get busy(): boolean {
    return isBusy(this.#state);
  }

  /** The access refusal, when there is one: the panel disables itself and says why. */
  get access(): Access {
    return this.#options.access();
  }

  /** The modes on offer for the current preview, or `null` before a preview or while the policy loads. */
  get offer(): ModeOffer | null {
    const state = this.#state;
    if (state.status !== "previewed") return null;
    const policy = this.#options.policy();
    if (policy === undefined) return null;
    const apply = this.#options.applyAccess();
    return offeredModes(state.preview, policy, {
      requiredMode: state.requiredMode,
      applyBlocked: apply.allowed ? null : apply.blocker,
      securityChange:
        typeof this.#options.securityChange === "function"
          ? this.#options.securityChange()
          : this.#options.securityChange,
    });
  }

  /** The confirmation the server asked for, while it waits for one. */
  get challenge(): Challenge | null {
    return this.#state.status === "needs_confirmation" ? this.#challenge : null;
  }

  /** 422 problems by dotted request path, for the caller's form to show on its own fields. */
  get fieldErrors(): Record<string, string[]> {
    const state = this.#state;
    if (state.status !== "failed" || state.failure.kind !== "fields") return {};
    const byPath: Record<string, string[]> = {};
    for (const problem of state.failure.fields) {
      (byPath[problem.path.join(".")] ??= []).push(problem.message);
    }
    return byPath;
  }

  /** The draft changed: the preview and any confirmation are gone, and a preview in flight is dropped. */
  edit(): void {
    const before = this.#state;
    this.#dispatch({ type: "edit" });
    if (before.status === "previewing" && this.#state.status === "draft") this.#abort();
  }

  /** Preview the draft as it stands (`dry_run: true`). */
  preview(): Promise<void> {
    this.#autoPreviewed = false;
    return this.#preview();
  }

  /** Register the previewed change with this mode (`dry_run: false`). */
  submit(mode: ApplyMode): Promise<void> {
    const offer = this.offer;
    if (!offer || !offer.modes.includes(mode) || !this.#allowed()) return Promise.resolve();
    const state = this.#state;
    this.#dispatch({ type: "submit", mode });
    if (this.#state === state) return Promise.resolve();
    return this.#send({ dry_run: false, apply_mode: mode });
  }

  /** Resend the same body, confirmed, with the server's token. */
  confirm(token: string): Promise<void> {
    const state = this.#state;
    if (state.status !== "needs_confirmation" || !this.#allowed()) return Promise.resolve();
    this.#dispatch({ type: "confirm" });
    return this.#send({
      dry_run: false,
      apply_mode: state.mode,
      confirmed: true,
      confirm_token: token,
    });
  }

  /** The person closed the confirmation without confirming. */
  cancelConfirmation(): void {
    this.#dispatch({ type: "cancel_confirmation" });
  }

  /** The token ran out: preview again (schema.md, the confirmation row). */
  expireConfirmation(): Promise<void> {
    this.#dispatch({ type: "confirmation_expired" });
    return this.#settle();
  }

  /** The panel is closing: abandon whatever is in flight. */
  close(): void {
    this.#abort();
    this.#dispatch({ type: "abort" });
  }

  #allowed(): boolean {
    return this.#options.access().allowed;
  }

  #dispatch(event: Event): void {
    this.#state = transition(this.#state, event);
    if (this.#state.status !== "needs_confirmation") this.#challenge = null;
  }

  #abort(): void {
    this.#flight?.abort();
    this.#flight = null;
  }

  #epoch(): number | undefined {
    const known = this.#options.epoch();
    const server = this.#serverEpoch;
    // Epochs only grow; the larger of the two is the newest the console has seen.
    const epoch = known === null ? server : server === null ? known : Math.max(known, server);
    return epoch ?? undefined;
  }

  async #preview(): Promise<void> {
    if (!this.#allowed()) return;
    const state = this.#state;
    this.#dispatch({ type: "preview" });
    if (this.#state === state) return;
    this.#previewed = this.#options.draft();
    await this.#send({ dry_run: true });
  }

  async #send(fields: FlowFields): Promise<void> {
    const draft = this.#previewed;
    if (!draft) return;
    const preview = fields.dry_run;
    this.#abort();
    const flight = new AbortController();
    this.#flight = flight;
    const epoch = this.#epoch();
    // The draft is spread first so no caller field can override the flow's own, and the legacy
    // field is removed even when a caller's object carries it (CLAUDE.md).
    const body = {
      ...draft,
      ...fields,
      ...(epoch === undefined ? {} : { base_schema_epoch: epoch }),
    };
    delete (body as { save_as_migration?: unknown }).save_as_migration;

    let event: Event;
    let challenge: Challenge | null = null;
    try {
      const answer = await this.#options.send(body, flight.signal);
      event = preview ? { type: "preview_answered", answer } : { type: "submit_answered", answer };
      // Read on arrival, so the token's lifetime counts from when the answer came (schema.md).
      if (!preview) challenge = challengeFromSchemaChange(answer);
    } catch (error) {
      event = preview ? { type: "preview_failed", error } : { type: "submit_failed", error };
    }
    // An answer for an abandoned request has no one to tell.
    if (flight.signal.aborted || this.#flight !== flight) return;
    this.#flight = null;
    this.#dispatch(event);
    if (this.#state.status === "needs_confirmation") this.#challenge = challenge;
    await this.#settle();
  }

  /** Follow-ups to a settled answer: report success, or refetch and preview again when stale. */
  async #settle(): Promise<void> {
    const state = this.#state;
    if (state.status === "applied" || state.status === "pending") {
      this.#options.onSettled?.(state);
      return;
    }
    if (state.status !== "stale" || this.#autoPreviewed) return;
    this.#autoPreviewed = true;
    if (state.currentEpoch !== null) this.#serverEpoch = state.currentEpoch;
    try {
      await this.#options.onStale?.(state.currentEpoch);
    } catch {
      // A failed refetch leaves the flow stale; the panel offers to preview again by hand.
      return;
    }
    if (this.#state === state) await this.#preview();
  }
}
