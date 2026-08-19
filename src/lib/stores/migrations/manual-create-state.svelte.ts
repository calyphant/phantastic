import type {
  ApiFailure,
  ApiResult,
  CreateMigrationRequest,
  MigrationResponse,
  ValidateMigrationRequest,
  ValidateMigrationResponse,
} from "$lib/api/types";
import type { MigrationRecoveryKey } from "./failure-recovery";
import type { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

/**
 * Manual create migration modal state (surface map § 4.3, todo task 24).
 *
 * The manual create flow is the one save-as-migration entry point where the
 * user — not a backend-authored diff — supplies the SQL. It still honors the
 * shared § 5 contract:
 *
 *   - Validate is always required before create; `submit()` refuses while
 *     validation is idle / invalid / in flight.
 *   - `generated_by` is fixed at "manual"; `source: "manual"` propagates
 *     through the caller's post-create refresh chain so timeline knows to
 *     invalidate.
 *   - Idempotent submit guard on every attempt; cleared on success/cancel.
 *
 * This state module deliberately owns its own composer inputs (`label`,
 * `upSql`, `downSql`) instead of accepting a pre-built `MigrationSaveChangePayload`:
 * the shared `MigrationSaveChangeModal` state expects backend-authored SQL
 * fixed at construction time, but for manual create the SQL only exists
 * once the user finishes typing.
 */

export type ManualValidationPhase =
  | { kind: "idle" }
  | { kind: "validating" }
  | { kind: "valid"; data: ValidateMigrationResponse }
  | { kind: "invalid"; error: string }
  | { kind: "network_error"; message: string };

export type ManualSubmissionPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; migration: MigrationResponse }
  | { kind: "error"; failureType: MigrationRecoveryKey; failure: ApiFailure };

export interface ManualCreateSnapshot {
  label: string;
  upSql: string;
  downSql: string;
  validation: ManualValidationPhase;
  submission: ManualSubmissionPhase;
}

export type ValidateFetcher = (
  connectionId: string,
  body: ValidateMigrationRequest,
  signal: AbortSignal,
) => Promise<ApiResult<ValidateMigrationResponse>>;

export type CreateFetcher = (
  connectionId: string,
  body: CreateMigrationRequest,
  signal: AbortSignal,
) => Promise<ApiResult<MigrationResponse>>;

export type ClassifyCreateFailure = (
  failure: ApiFailure,
) => MigrationRecoveryKey | "not_found";

export interface ManualCreateFetchers {
  validate: ValidateFetcher;
  create: CreateFetcher;
  classifyFailure: ClassifyCreateFailure;
}

export interface ManualCreateStateOptions {
  connectionId: string;
  fetchers: ManualCreateFetchers;
  guard?: MigrationIdempotentSubmitGuard;
  /**
   * Emits after a 201 with the created migration. The manual modal itself
   * only refreshes the timeline via the caller's own hook — the state module
   * hands the migration back and stops.
   */
  onSuccess?: (migration: MigrationResponse) => void;
  onError?: (err: unknown) => void;
  /** Optional seed values (e.g. re-open with the last user's draft). */
  initial?: Partial<Pick<ManualCreateSnapshot, "label" | "upSql" | "downSql">>;
}

export interface ManualCreateState {
  readonly snapshot: ManualCreateSnapshot;
  readonly canValidate: boolean;
  readonly canSubmit: boolean;
  setLabel(label: string): void;
  setUpSql(sql: string): void;
  setDownSql(sql: string): void;
  validate(): Promise<void>;
  submit(): Promise<void>;
  cancel(): void;
  dispose(): void;
}

export function createManualCreateState(
  options: ManualCreateStateOptions,
): ManualCreateState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();

  let snapshot = $state<ManualCreateSnapshot>({
    label: options.initial?.label ?? "",
    upSql: options.initial?.upSql ?? "",
    downSql: options.initial?.downSql ?? "",
    validation: { kind: "idle" },
    submission: { kind: "idle" },
  });

  let disposed = false;
  let validateController: AbortController | null = null;
  let submitController: AbortController | null = null;

  function markSqlEdited(): void {
    // Any edit to up_sql invalidates the last validation result — the user
    // has to re-run validate before create is allowed again. Down SQL edits
    // don't touch validation because the backend only checks up_sql.
    if (snapshot.validation.kind !== "idle") {
      snapshot = { ...snapshot, validation: { kind: "idle" } };
    }
  }

  function setLabel(label: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, label };
  }

  function setUpSql(sql: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, upSql: sql };
    markSqlEdited();
  }

  function setDownSql(sql: string): void {
    if (disposed) return;
    snapshot = { ...snapshot, downSql: sql };
  }

  async function validate(): Promise<void> {
    if (disposed) return;
    if (!snapshot.upSql.trim()) return;

    validateController?.abort();
    const ctrl = new AbortController();
    validateController = ctrl;

    snapshot = { ...snapshot, validation: { kind: "validating" } };

    try {
      const result = await options.fetchers.validate(
        options.connectionId,
        { up_sql: snapshot.upSql },
        ctrl.signal,
      );
      if (disposed || ctrl.signal.aborted) return;
      if (result.ok) {
        if (result.data.syntax_valid) {
          snapshot = { ...snapshot, validation: { kind: "valid", data: result.data } };
        } else {
          snapshot = {
            ...snapshot,
            validation: {
              kind: "invalid",
              error: result.data.validation_error ?? "SQL failed validation.",
            },
          };
        }
      } else {
        snapshot = {
          ...snapshot,
          validation: { kind: "network_error", message: extractMessage(result) },
        };
      }
    } catch (err) {
      if (ctrl.signal.aborted || disposed) return;
      snapshot = {
        ...snapshot,
        validation: {
          kind: "network_error",
          message: err instanceof Error ? err.message : "Validation failed.",
        },
      };
    }
  }

  async function submit(): Promise<void> {
    if (disposed) return;
    if (snapshot.submission.kind === "submitting") return;
    if (snapshot.validation.kind !== "valid") return;
    if (!snapshot.label.trim()) return;
    if (!snapshot.upSql.trim()) return;

    submitController?.abort();
    const ctrl = new AbortController();
    submitController = ctrl;

    guard.keyForAttempt();
    const body: CreateMigrationRequest = {
      label: snapshot.label.trim(),
      up_sql: snapshot.upSql,
      generated_by: "manual",
    };
    if (snapshot.downSql.trim()) {
      body.down_sql = snapshot.downSql;
    }

    snapshot = { ...snapshot, submission: { kind: "submitting" } };

    try {
      const result = await options.fetchers.create(
        options.connectionId,
        body,
        ctrl.signal,
      );
      if (disposed || ctrl.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        snapshot = { ...snapshot, submission: { kind: "success", migration: result.data } };
        options.onSuccess?.(result.data);
        return;
      }
      const classified = options.fetchers.classifyFailure(result);
      snapshot = {
        ...snapshot,
        submission: {
          kind: "error",
          failureType: classified === "not_found" ? "migration_not_found" : classified,
          failure: result,
        },
      };
    } catch (err) {
      if (ctrl.signal.aborted || disposed) return;
      snapshot = {
        ...snapshot,
        submission: {
          kind: "error",
          failureType: "unknown",
          failure: transportFailure(err),
        },
      };
      options.onError?.(err);
    }
  }

  function cancel(): void {
    if (disposed) return;
    validateController?.abort();
    submitController?.abort();
    guard.clear();
    if (snapshot.submission.kind !== "success") {
      snapshot = {
        ...snapshot,
        validation: { kind: "idle" },
        submission: { kind: "idle" },
      };
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    validateController?.abort();
    submitController?.abort();
  }

  return {
    get snapshot() {
      return snapshot;
    },
    get canValidate() {
      if (disposed) return false;
      if (!snapshot.upSql.trim()) return false;
      if (snapshot.validation.kind === "validating") return false;
      return true;
    },
    get canSubmit() {
      if (disposed) return false;
      if (snapshot.submission.kind === "submitting" || snapshot.submission.kind === "success") return false;
      if (snapshot.validation.kind !== "valid") return false;
      if (!snapshot.label.trim()) return false;
      if (!snapshot.upSql.trim()) return false;
      return true;
    },
    setLabel,
    setUpSql,
    setDownSql,
    validate,
    submit,
    cancel,
    dispose,
  };
}

function extractMessage(failure: ApiFailure): string {
  const detail = failure.error.detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && "message" in detail) {
    const d = detail as { message?: string };
    if (typeof d.message === "string") return d.message;
  }
  return failure.error.error;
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
