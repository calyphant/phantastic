import type {
  ApiFailure,
  ApiResult,
  MigrationApplyWindowDeleteRequest,
  MigrationApplyWindowDeleteResponse,
  MigrationApplyWindowPatchRequest,
  MigrationApplyWindowRequest,
  MigrationApplyWindowResponse,
  MigrationApprovalPolicyRiskLevel,
} from "$lib/api/types";
import type { MigrationRecoveryKey } from "./failure-recovery";
import {
  createMigrationIdempotentSubmitGuard,
  type MigrationIdempotentSubmitGuard,
} from "./idempotency.svelte";

/**
 * Apply-window create / edit / delete modal state (surface map § 4.3 rows
 * "Apply-window create/edit/delete modal"). The three flows share the same
 * validator (`validateApplyWindowInput`) because the field constraints — name
 * length, at least one weekday, well-formed times, present timezone — are
 * identical on create and edit; edit sends only the fields the user touched.
 *
 * Fields kept in the state:
 * - `name` — 1..128 chars, trimmed.
 * - `timezone` — IANA name (default "UTC"); required non-empty.
 * - `daysOfWeek` — Set of 0..6 (0=Monday..6=Sunday, matching `days_of_week`
 *   in src/docs/api/migrations.md). At least one.
 * - `startTime` / `endTime` — "HH:MM" strings; serialize as "HH:MM:00".
 * - `appliesToRiskLevels` — subset of MigrationApprovalPolicyRiskLevel.
 * - `isActive` — boolean.
 * - `connectionScope` — "connection" | "workspace"; create-only.
 *
 * The backend rejects overnight windows (`end_time <= start_time`) with
 * `GOVERNANCE_POLICY_MALFORMED`; the client rejects the same case up front
 * so the error surfaces inline instead of round-tripping to the server.
 */

const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const HHMMSS_PATTERN = /^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/;
const NAME_MAX = 128;

export interface ApplyWindowInput {
  name: string;
  timezone: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  appliesToRiskLevels: MigrationApprovalPolicyRiskLevel[];
  isActive: boolean;
  connectionScope: "connection" | "workspace";
}

export interface ApplyWindowValidationErrors {
  name: string | null;
  timezone: string | null;
  daysOfWeek: string | null;
  startTime: string | null;
  endTime: string | null;
}

export type ApplyWindowModalPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; window: MigrationApplyWindowResponse }
  | { kind: "deleted"; windowId: string }
  | {
      kind: "error";
      failureType: MigrationRecoveryKey | "not_found";
      failure: ApiFailure;
    };

export interface ApplyWindowModalSnapshot {
  input: ApplyWindowInput;
  original: ApplyWindowInput;
  errors: ApplyWindowValidationErrors;
  phase: ApplyWindowModalPhase;
  dirty: boolean;
}

export type ApplyWindowClassifyFailure = (
  failure: ApiFailure
) => MigrationRecoveryKey | "not_found";

export type ApplyWindowCreateFetcher = (
  connectionId: string,
  body: MigrationApplyWindowRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationApplyWindowResponse>>;

export type ApplyWindowEditFetcher = (
  connectionId: string,
  windowId: string,
  body: MigrationApplyWindowPatchRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationApplyWindowResponse>>;

export type ApplyWindowDeleteFetcher = (
  connectionId: string,
  windowId: string,
  body: MigrationApplyWindowDeleteRequest,
  signal: AbortSignal
) => Promise<ApiResult<MigrationApplyWindowDeleteResponse>>;

// ─── Validation ──────────────────────────────────────────────────────────

function normalizeTime(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (HHMM_PATTERN.test(trimmed)) return trimmed;
  // Accept HH:MM:SS from a loaded window row and truncate to HH:MM for the
  // input; the render layer uses the truncated value but submit serializes
  // back with :00 so the wire always sees the same shape.
  if (HHMMSS_PATTERN.test(trimmed)) return trimmed.slice(0, 5);
  return null;
}

function serializeTime(raw: string): string {
  const normalized = normalizeTime(raw);
  return normalized ? `${normalized}:00` : raw;
}

function validateApplyWindowInput(input: ApplyWindowInput): ApplyWindowValidationErrors {
  const nameTrimmed = input.name.trim();
  const timezoneTrimmed = input.timezone.trim();
  const normalizedStart = normalizeTime(input.startTime);
  const normalizedEnd = normalizeTime(input.endTime);
  return {
    name:
      nameTrimmed.length === 0
        ? "Name is required."
        : nameTrimmed.length > NAME_MAX
          ? `Name must be ≤ ${NAME_MAX} characters.`
          : null,
    timezone: timezoneTrimmed.length === 0 ? "Timezone is required." : null,
    daysOfWeek: input.daysOfWeek.length === 0 ? "Pick at least one day." : null,
    startTime: normalizedStart === null ? "Use HH:MM (24-hour)." : null,
    endTime:
      normalizedEnd === null
        ? "Use HH:MM (24-hour)."
        : normalizedStart !== null && normalizedEnd <= normalizedStart
          ? "End time must be after start time."
          : null,
  };
}

function hasError(errors: ApplyWindowValidationErrors): boolean {
  return (Object.values(errors) as Array<string | null>).some((v) => v !== null);
}

function inputsEqual(a: ApplyWindowInput, b: ApplyWindowInput): boolean {
  if (a.name.trim() !== b.name.trim()) return false;
  if (a.timezone.trim() !== b.timezone.trim()) return false;
  if (a.isActive !== b.isActive) return false;
  if (a.connectionScope !== b.connectionScope) return false;
  if (normalizeTime(a.startTime) !== normalizeTime(b.startTime)) return false;
  if (normalizeTime(a.endTime) !== normalizeTime(b.endTime)) return false;
  if (a.daysOfWeek.length !== b.daysOfWeek.length) return false;
  const aDays = [...a.daysOfWeek].sort();
  const bDays = [...b.daysOfWeek].sort();
  for (let i = 0; i < aDays.length; i++) if (aDays[i] !== bDays[i]) return false;
  if (a.appliesToRiskLevels.length !== b.appliesToRiskLevels.length) return false;
  const aRisks = [...a.appliesToRiskLevels].sort();
  const bRisks = [...b.appliesToRiskLevels].sort();
  for (let i = 0; i < aRisks.length; i++) if (aRisks[i] !== bRisks[i]) return false;
  return true;
}

function defaultInput(): ApplyWindowInput {
  return {
    name: "",
    timezone: "UTC",
    daysOfWeek: [0, 1, 2, 3, 4], // Mon–Fri by default: safest for "risky-hour" windows.
    startTime: "09:00",
    endTime: "17:00",
    appliesToRiskLevels: [],
    isActive: true,
    connectionScope: "connection",
  };
}

function inputFromWindow(window: MigrationApplyWindowResponse): ApplyWindowInput {
  return {
    name: window.name,
    timezone: window.timezone,
    daysOfWeek: [...window.days_of_week],
    startTime: normalizeTime(window.start_time) ?? window.start_time,
    endTime: normalizeTime(window.end_time) ?? window.end_time,
    appliesToRiskLevels: [...window.applies_to_risk_levels],
    isActive: window.is_active,
    connectionScope: window.connection_id ? "connection" : "workspace",
  };
}

function transportFailure(err: unknown): ApiFailure {
  return {
    ok: false,
    error: {
      error: "transport_error",
      detail: err instanceof Error ? err.message : "Network error",
      status: 0,
    },
    meta: { status: 0, headers: new Headers(), contentType: "" },
  };
}

// ─── Create modal ────────────────────────────────────────────────────────

export interface ApplyWindowCreateStateOptions {
  connectionId: string;
  fetch: ApplyWindowCreateFetcher;
  classifyFailure: ApplyWindowClassifyFailure;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: (window: MigrationApplyWindowResponse) => void;
  onError?: (err: unknown) => void;
}

export interface ApplyWindowCreateState {
  readonly snapshot: ApplyWindowModalSnapshot;
  readonly canSubmit: boolean;
  setInput(patch: Partial<ApplyWindowInput>): void;
  toggleDay(day: number): void;
  toggleRiskLevel(level: MigrationApprovalPolicyRiskLevel): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

function makeSnapshot(
  input: ApplyWindowInput,
  original: ApplyWindowInput
): ApplyWindowModalSnapshot {
  return {
    input,
    original,
    errors: validateApplyWindowInput(input),
    phase: { kind: "idle" },
    dirty: !inputsEqual(input, original),
  };
}

export function createApplyWindowCreateState(
  options: ApplyWindowCreateStateOptions
): ApplyWindowCreateState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const seed = defaultInput();
  let snapshot = $state<ApplyWindowModalSnapshot>(makeSnapshot(seed, seed));
  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function applyInputPatch(patch: Partial<ApplyWindowInput>): void {
    const nextInput: ApplyWindowInput = { ...snapshot.input, ...patch };
    snapshot = {
      ...snapshot,
      input: nextInput,
      errors: validateApplyWindowInput(nextInput),
      dirty: !inputsEqual(nextInput, snapshot.original),
      phase: snapshot.phase.kind === "error" ? { kind: "idle" } : snapshot.phase,
    };
  }

  function setInput(patch: Partial<ApplyWindowInput>): void {
    if (disposed) return;
    applyInputPatch(patch);
  }

  function toggleDay(day: number): void {
    if (disposed || day < 0 || day > 6) return;
    const has = snapshot.input.daysOfWeek.includes(day);
    const next = has
      ? snapshot.input.daysOfWeek.filter((d) => d !== day)
      : [...snapshot.input.daysOfWeek, day];
    applyInputPatch({ daysOfWeek: next.sort() });
  }

  function toggleRiskLevel(level: MigrationApprovalPolicyRiskLevel): void {
    if (disposed) return;
    const has = snapshot.input.appliesToRiskLevels.includes(level);
    const next = has
      ? snapshot.input.appliesToRiskLevels.filter((l) => l !== level)
      : [...snapshot.input.appliesToRiskLevels, level];
    applyInputPatch({ appliesToRiskLevels: next });
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (hasError(snapshot.errors)) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    const body: MigrationApplyWindowRequest = {
      idempotency_key: guard.keyForAttempt(),
      connection_scope: snapshot.input.connectionScope,
      name: snapshot.input.name.trim(),
      timezone: snapshot.input.timezone.trim(),
      days_of_week: [...snapshot.input.daysOfWeek].sort(),
      start_time: serializeTime(snapshot.input.startTime),
      end_time: serializeTime(snapshot.input.endTime),
      applies_to_risk_levels: [...snapshot.input.appliesToRiskLevels],
      is_active: snapshot.input.isActive,
    };

    try {
      const result = await options.fetch(options.connectionId, body, local.signal);
      if (disposed || local.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, phase: { kind: "success", window: result.data } };
        options.onSuccess?.(result.data);
        return;
      }
      snapshot = {
        ...snapshot,
        phase: {
          kind: "error",
          failureType: options.classifyFailure(result),
          failure: result,
        },
      };
    } catch (err) {
      if (local.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        ...snapshot,
        phase: { kind: "error", failureType: "unknown", failure: transportFailure(err) },
      };
      options.onError?.(err);
    } finally {
      inFlight = false;
    }
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    guard.clear();
    if (snapshot.phase.kind !== "success") {
      snapshot = { ...snapshot, phase: { kind: "idle" } };
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    controller?.abort();
    controller = null;
  }

  return {
    get snapshot() {
      return snapshot;
    },
    get canSubmit() {
      if (inFlight) return false;
      if (hasError(snapshot.errors)) return false;
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    setInput,
    toggleDay,
    toggleRiskLevel,
    submit,
    cancel,
    dispose,
  };
}

// ─── Edit modal ──────────────────────────────────────────────────────────

export interface ApplyWindowEditStateOptions {
  connectionId: string;
  window: MigrationApplyWindowResponse;
  fetch: ApplyWindowEditFetcher;
  classifyFailure: ApplyWindowClassifyFailure;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: (window: MigrationApplyWindowResponse) => void;
  onError?: (err: unknown) => void;
}

export interface ApplyWindowEditState {
  readonly snapshot: ApplyWindowModalSnapshot;
  readonly canSubmit: boolean;
  setInput(patch: Partial<ApplyWindowInput>): void;
  toggleDay(day: number): void;
  toggleRiskLevel(level: MigrationApprovalPolicyRiskLevel): void;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

export function createApplyWindowEditState(
  options: ApplyWindowEditStateOptions
): ApplyWindowEditState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  const original = inputFromWindow(options.window);
  let snapshot = $state<ApplyWindowModalSnapshot>(makeSnapshot({ ...original }, original));
  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  function applyInputPatch(patch: Partial<ApplyWindowInput>): void {
    const nextInput: ApplyWindowInput = { ...snapshot.input, ...patch };
    snapshot = {
      ...snapshot,
      input: nextInput,
      errors: validateApplyWindowInput(nextInput),
      dirty: !inputsEqual(nextInput, snapshot.original),
      phase: snapshot.phase.kind === "error" ? { kind: "idle" } : snapshot.phase,
    };
  }

  function setInput(patch: Partial<ApplyWindowInput>): void {
    if (disposed) return;
    applyInputPatch(patch);
  }

  function toggleDay(day: number): void {
    if (disposed || day < 0 || day > 6) return;
    const has = snapshot.input.daysOfWeek.includes(day);
    const next = has
      ? snapshot.input.daysOfWeek.filter((d) => d !== day)
      : [...snapshot.input.daysOfWeek, day];
    applyInputPatch({ daysOfWeek: next.sort() });
  }

  function toggleRiskLevel(level: MigrationApprovalPolicyRiskLevel): void {
    if (disposed) return;
    const has = snapshot.input.appliesToRiskLevels.includes(level);
    const next = has
      ? snapshot.input.appliesToRiskLevels.filter((l) => l !== level)
      : [...snapshot.input.appliesToRiskLevels, level];
    applyInputPatch({ appliesToRiskLevels: next });
  }

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (!snapshot.dirty) return;
    if (hasError(snapshot.errors)) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    snapshot = { ...snapshot, phase: { kind: "submitting" } };

    // Send only fields the user actually changed. Guards against overwriting
    // a peer's edit landing between open and save.
    const body: MigrationApplyWindowPatchRequest = { idempotency_key: guard.keyForAttempt() };
    if (snapshot.input.name.trim() !== snapshot.original.name.trim()) {
      body.name = snapshot.input.name.trim();
    }
    if (snapshot.input.timezone.trim() !== snapshot.original.timezone.trim()) {
      body.timezone = snapshot.input.timezone.trim();
    }
    if (normalizeTime(snapshot.input.startTime) !== normalizeTime(snapshot.original.startTime)) {
      body.start_time = serializeTime(snapshot.input.startTime);
    }
    if (normalizeTime(snapshot.input.endTime) !== normalizeTime(snapshot.original.endTime)) {
      body.end_time = serializeTime(snapshot.input.endTime);
    }
    const daysChanged =
      snapshot.input.daysOfWeek.length !== snapshot.original.daysOfWeek.length ||
      [...snapshot.input.daysOfWeek].sort().join(",") !==
        [...snapshot.original.daysOfWeek].sort().join(",");
    if (daysChanged) body.days_of_week = [...snapshot.input.daysOfWeek].sort();
    const risksChanged =
      snapshot.input.appliesToRiskLevels.length !== snapshot.original.appliesToRiskLevels.length ||
      [...snapshot.input.appliesToRiskLevels].sort().join(",") !==
        [...snapshot.original.appliesToRiskLevels].sort().join(",");
    if (risksChanged) body.applies_to_risk_levels = [...snapshot.input.appliesToRiskLevels];
    if (snapshot.input.isActive !== snapshot.original.isActive) {
      body.is_active = snapshot.input.isActive;
    }

    try {
      const result = await options.fetch(
        options.connectionId,
        options.window.id,
        body,
        local.signal
      );
      if (disposed || local.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, phase: { kind: "success", window: result.data } };
        options.onSuccess?.(result.data);
        return;
      }
      snapshot = {
        ...snapshot,
        phase: {
          kind: "error",
          failureType: options.classifyFailure(result),
          failure: result,
        },
      };
    } catch (err) {
      if (local.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        ...snapshot,
        phase: { kind: "error", failureType: "unknown", failure: transportFailure(err) },
      };
      options.onError?.(err);
    } finally {
      inFlight = false;
    }
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    guard.clear();
    if (snapshot.phase.kind !== "success") {
      snapshot = { ...snapshot, phase: { kind: "idle" } };
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    controller?.abort();
    controller = null;
  }

  return {
    get snapshot() {
      return snapshot;
    },
    get canSubmit() {
      if (inFlight) return false;
      if (!snapshot.dirty) return false;
      if (hasError(snapshot.errors)) return false;
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    setInput,
    toggleDay,
    toggleRiskLevel,
    submit,
    cancel,
    dispose,
  };
}

// ─── Delete modal ────────────────────────────────────────────────────────

export interface ApplyWindowDeleteStateOptions {
  connectionId: string;
  window: MigrationApplyWindowResponse;
  fetch: ApplyWindowDeleteFetcher;
  classifyFailure: ApplyWindowClassifyFailure;
  guard?: MigrationIdempotentSubmitGuard;
  onSuccess?: (windowId: string) => void;
  onError?: (err: unknown) => void;
}

export interface ApplyWindowDeleteState {
  readonly snapshot: { phase: ApplyWindowModalPhase };
  readonly canSubmit: boolean;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

export function createApplyWindowDeleteState(
  options: ApplyWindowDeleteStateOptions
): ApplyWindowDeleteState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();
  let snapshot = $state<{ phase: ApplyWindowModalPhase }>({ phase: { kind: "idle" } });
  let inFlight = false;
  let controller: AbortController | null = null;
  let disposed = false;

  async function submit(): Promise<void> {
    if (disposed || inFlight) return;
    if (snapshot.phase.kind !== "idle" && snapshot.phase.kind !== "error") return;

    inFlight = true;
    controller?.abort();
    const local = new AbortController();
    controller = local;
    snapshot = { phase: { kind: "submitting" } };

    const body: MigrationApplyWindowDeleteRequest = {
      idempotency_key: guard.keyForAttempt(),
      // The API doc types this as the literal `true` — the modal shouldn't
      // even present submit unless the user has confirmed the primary CTA.
      confirm_delete: true,
    };

    try {
      const result = await options.fetch(
        options.connectionId,
        options.window.id,
        body,
        local.signal
      );
      if (disposed || local.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        snapshot = { phase: { kind: "deleted", windowId: options.window.id } };
        options.onSuccess?.(options.window.id);
        return;
      }
      snapshot = {
        phase: {
          kind: "error",
          failureType: options.classifyFailure(result),
          failure: result,
        },
      };
    } catch (err) {
      if (local.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        phase: { kind: "error", failureType: "unknown", failure: transportFailure(err) },
      };
      options.onError?.(err);
    } finally {
      inFlight = false;
    }
  }

  function cancel(): void {
    if (disposed) return;
    controller?.abort();
    controller = null;
    guard.clear();
    if (snapshot.phase.kind !== "deleted") {
      snapshot = { phase: { kind: "idle" } };
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    controller?.abort();
    controller = null;
  }

  return {
    get snapshot() {
      return snapshot;
    },
    get canSubmit() {
      if (inFlight) return false;
      return snapshot.phase.kind === "idle" || snapshot.phase.kind === "error";
    },
    submit,
    cancel,
    dispose,
  };
}

// ─── Utilities exposed for the UI layer ──────────────────────────────────

export {
  validateApplyWindowInput,
  hasError as hasApplyWindowValidationError,
  serializeTime as serializeApplyWindowTime,
  normalizeTime as normalizeApplyWindowTime,
  defaultInput as defaultApplyWindowInput,
  inputFromWindow as applyWindowInputFromResponse,
};

export const APPLY_WINDOW_RISK_LEVELS: readonly MigrationApprovalPolicyRiskLevel[] = Object.freeze([
  "safe",
  "normal",
  "risky",
  "destructive",
  "security_sensitive",
]);

// Monday-first, matching the API's `days_of_week` convention (0=Monday..6=Sunday):
// index i is both the wire value and the display position, so no separate
// UI-only remapping is needed anywhere this constant is consumed.
export const APPLY_WINDOW_DAY_LABELS: readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
] = Object.freeze(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) as never;
