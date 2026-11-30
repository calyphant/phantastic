import {
  fieldErrorsOf,
  isApiError,
  type ApplyMode,
  type FieldError,
  type SchemaChangeApplyResponse,
  type SqlPreviewResponse,
} from "#lib/api/index.ts";

// The schema-change flow as a pure transition function (plan/rebuild/schema.md, "The
// schema-change flow"; decision D2). Every route that previews and registers a change runs
// through it. It holds what the server answered and never what the console could compute: no
// SQL, risk, conflict or confirmation is made up here (C1). A confirmation token is never part of
// the state, so a state can be logged or inspected without leaking one (C8): the token stays in
// the dialog that asks.

/** What the schema-change routes answer: the preview shape, or the registry's apply shape. */
export type Answer = SqlPreviewResponse | SchemaChangeApplyResponse;

/** A blocker that a new preview cannot clear. */
type Blocked =
  | {
      /** `READ_ONLY_CONNECTION`: the connected role cannot write. Edits stay off on this connection. */
      kind: "read_only";
      message: string | null;
      hint: string | null;
      currentRole: string | null;
      missingPrivileges: string[];
    }
  | {
      /** `ENUM_VALUE_DROP_UNSUPPORTED`: PostgreSQL cannot drop an enum value. */
      kind: "enum_value_drop";
      message: string | null;
    }
  | {
      /** `status: "blocked"`: governance or a precondition refused it. */
      kind: "refused";
      code: string | null;
      message: string | null;
      error: string | null;
      answer: Answer;
    };

type Failure =
  | { kind: "answer"; code: string | null; message: string | null; error: string | null }
  | { kind: "fields"; fields: FieldError[]; error: unknown }
  | { kind: "error"; error: unknown };

/** Why the flow went stale. Either way it refetches the epoch and previews again. */
type StaleReason = "schema_changed" | "confirmation_expired";

export type State =
  | { status: "draft" }
  | { status: "previewing" }
  | {
      status: "previewed";
      preview: Answer;
      /** The server refused a direct change: it must be registered with this mode. */
      requiredMode: ApplyMode | null;
    }
  | { status: "submitting"; preview: Answer; mode: ApplyMode; confirming: boolean }
  | { status: "needs_confirmation"; preview: Answer; answer: Answer; mode: ApplyMode }
  | { status: "applied"; answer: Answer }
  | { status: "pending"; answer: Answer; migrationId: string }
  | { status: "blocked"; blocked: Blocked; preview: Answer | null }
  | { status: "failed"; failure: Failure; preview: Answer | null }
  | {
      status: "stale";
      reason: StaleReason;
      /** The epoch the server reported, when it did; the caller refetches either way. */
      currentEpoch: number | null;
    };

export type Event =
  | { type: "edit" }
  | { type: "preview" }
  | { type: "preview_answered"; answer: Answer }
  | { type: "preview_failed"; error: unknown }
  | { type: "submit"; mode: ApplyMode }
  | { type: "submit_answered"; answer: Answer }
  | { type: "submit_failed"; error: unknown }
  | { type: "confirm" }
  | { type: "cancel_confirmation" }
  | { type: "confirmation_expired" }
  | { type: "abort" };

export const INITIAL: State = { status: "draft" };

/** States in which a request is in flight. */
export const isBusy = (state: State): boolean =>
  state.status === "previewing" || state.status === "submitting";

const STALE = "STALE_SCHEMA";
/**
 * The registry's confirmation answers (schema-editor.md, "Confirmation tokens"): `status:
 * "blocked"` with `CONFIRMATION_REQUIRED` the first time, or `CONFIRMATION_INVALID` with a fresh
 * challenge after a refused token. Both carry the token in the `CONFIRMATION_CHALLENGE` warning.
 */
const CONFIRMATION_CODES = new Set(["CONFIRMATION_REQUIRED", "CONFIRMATION_INVALID"]);
/** No token could be issued (the token store is down): no confirm button, try again later. */
const CONFIRMATION_UNAVAILABLE = "CONFIRMATION_UNAVAILABLE";
const REGISTRATION_REQUIRED = "MIGRATION_REGISTRATION_REQUIRED";
const ENUM_DROP = "ENUM_VALUE_DROP_UNSUPPORTED";
const READ_ONLY = "READ_ONLY_CONNECTION";

/** Statuses that leave a registered migration to follow on the timeline. */
const REGISTERED = new Set(["pending", "queued", "needs-review", "applying"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value : null;

const epochOf = (answer: Answer): number | null => answer.current_schema_epoch ?? null;

const hasChallenge = (answer: Answer): boolean =>
  answer.warnings?.some((warning) => warning.code === "CONFIRMATION_CHALLENGE") ?? false;

/** The answer's own words, kept apart so the view shows both (schema.md: "message and error"). */
const words = (answer: Answer) => ({
  code: answer.code ?? null,
  message: answer.message ?? null,
  error: answer.error ?? null,
});

function readOnly(error: { message: string; detail: unknown }): Blocked {
  const detail = isRecord(error.detail) ? error.detail : {};
  const privileges = Array.isArray(detail.missing_privileges) ? detail.missing_privileges : [];
  return {
    kind: "read_only",
    message: text(detail.message) ?? text(error.message),
    hint: text(detail.hint),
    currentRole: text(detail.current_role),
    missingPrivileges: privileges.filter((item): item is string => typeof item === "string"),
  };
}

/**
 * A failed request, read for the codes that change the flow and otherwise kept to show. A stale
 * schema is never an HTTP error: it arrives as a `200` answer with `STALE_SCHEMA` (schema-editor.md,
 * "Registry refusals"), so only `fromAnswer` reads it.
 */
function fromError(error: unknown, preview: Answer | null): State {
  if (!isApiError(error)) return { status: "failed", failure: { kind: "error", error }, preview };
  if (error.code === READ_ONLY) {
    return { status: "blocked", blocked: readOnly(error), preview };
  }
  if (error.code === ENUM_DROP) {
    return {
      status: "blocked",
      blocked: { kind: "enum_value_drop", message: text(error.message) },
      preview,
    };
  }
  if (error.code === REGISTRATION_REQUIRED && preview) {
    return { status: "previewed", preview, requiredMode: "pending" };
  }
  if (error.status === 422) {
    return {
      status: "failed",
      failure: { kind: "fields", fields: fieldErrorsOf(error), error },
      preview,
    };
  }
  return { status: "failed", failure: { kind: "error", error }, preview };
}

/**
 * What an answer means for the flow, in the order of the Answer table in schema.md. A preview
 * and a submit share the reading; only a submit can apply, register or ask for confirmation.
 */
function fromAnswer(answer: Answer, preview: Answer | null, mode: ApplyMode | null): State {
  if (answer.code === STALE || answer.status === "refresh-needed") {
    return { status: "stale", reason: "schema_changed", currentEpoch: epochOf(answer) };
  }
  if (answer.code === ENUM_DROP) {
    return {
      status: "blocked",
      blocked: { kind: "enum_value_drop", message: answer.message ?? null },
      preview,
    };
  }
  if (answer.code === REGISTRATION_REQUIRED) {
    return { status: "previewed", preview: preview ?? answer, requiredMode: "pending" };
  }
  // A confirmation request is a `blocked` answer, so it is read before any other block. A preview
  // never asks: a dry run issues no token, even when it says confirmation will be needed.
  const asksToConfirm = answer.requires_confirmation || CONFIRMATION_CODES.has(answer.code ?? "");
  if (!answer.dry_run && asksToConfirm && preview && mode) {
    // Confirmation needs the server's token; without the warning that carries it there is
    // nothing to confirm with, and the change is not applied.
    if (hasChallenge(answer)) return { status: "needs_confirmation", preview, answer, mode };
    return { status: "failed", failure: { kind: "answer", ...words(answer) }, preview };
  }
  if (answer.code === CONFIRMATION_UNAVAILABLE) {
    return { status: "failed", failure: { kind: "answer", ...words(answer) }, preview };
  }
  if (answer.status === "blocked") {
    return { status: "blocked", blocked: { kind: "refused", ...words(answer), answer }, preview };
  }
  if (answer.status === "failed") {
    return { status: "failed", failure: { kind: "answer", ...words(answer) }, preview };
  }
  if (answer.dry_run) {
    return { status: "previewed", preview: answer, requiredMode: null };
  }
  if (answer.status === "applied" || ("applied" in answer && answer.applied === true)) {
    return { status: "applied", answer };
  }
  if (answer.migration_id && answer.status && REGISTERED.has(answer.status)) {
    return { status: "pending", answer, migrationId: answer.migration_id };
  }
  // A submit answer the table does not cover is not a success: say so rather than guess (C1).
  return {
    status: "failed",
    failure: { kind: "answer", ...words(answer) },
    preview,
  };
}

/**
 * The next state. An event that does not apply to the current state leaves it unchanged, so a
 * late answer from an abandoned request cannot move the flow.
 */
export function transition(state: State, event: Event): State {
  switch (event.type) {
    case "edit":
      // An edit discards the preview, and with it any confirmation (schema.md, rule 6). A
      // read-only connection stays blocked: no edit there can be sent. A submit in flight keeps
      // the draft locked until it answers.
      if (state.status === "submitting") return state;
      if (state.status === "blocked" && state.blocked.kind === "read_only") return state;
      return state.status === "draft" ? state : INITIAL;

    case "preview":
      if (isBusy(state)) return state;
      if (state.status === "blocked" && state.blocked.kind === "read_only") return state;
      if (state.status === "needs_confirmation") return state;
      return { status: "previewing" };

    case "preview_answered":
      if (state.status !== "previewing") return state;
      return fromAnswer(event.answer, null, null);

    case "preview_failed":
      if (state.status !== "previewing") return state;
      return fromError(event.error, null);

    case "submit":
      if (state.status !== "previewed") return state;
      // A required mode is the only one the server will take after a registration refusal.
      if (state.requiredMode && event.mode !== state.requiredMode) return state;
      return { status: "submitting", preview: state.preview, mode: event.mode, confirming: false };

    case "confirm":
      if (state.status !== "needs_confirmation") return state;
      return { status: "submitting", preview: state.preview, mode: state.mode, confirming: true };

    case "submit_answered":
      if (state.status !== "submitting") return state;
      return fromAnswer(event.answer, state.preview, state.mode);

    case "submit_failed":
      if (state.status !== "submitting") return state;
      return fromError(event.error, state.preview);

    case "cancel_confirmation":
      if (state.status !== "needs_confirmation") return state;
      return { status: "previewed", preview: state.preview, requiredMode: null };

    case "confirmation_expired":
      if (state.status !== "needs_confirmation") return state;
      return { status: "stale", reason: "confirmation_expired", currentEpoch: null };

    case "abort":
      // The panel closed: whatever was in flight no longer has anyone to answer. An abandoned
      // submit may still have reached the server, so its preview is not reused: the next try
      // previews again against the epoch of that moment, and a stale retry fails rather than
      // registering twice (schema.md, "Retries").
      return isBusy(state) ? INITIAL : state;
  }
}
