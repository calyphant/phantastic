import type {
  ApiFailure,
  ApiResult,
  GetGovernancePolicyParams,
  MigrationApplyWindowResponse,
  MigrationApprovalPolicyRiskLevel,
  MigrationGovernancePolicyGetResponse,
  MigrationGovernancePolicyRequest,
  MigrationGovernancePolicyResponse,
  MigrationPaginatedList,
  UpdateGovernancePolicyParams,
} from "#lib/api/types.ts";
import type { MigrationsApi } from "#lib/api/engine/migrations.ts";
import type { MigrationRecoveryKey } from "./failure-recovery";
import {
  createMigrationIdempotentSubmitGuard,
  type MigrationIdempotentSubmitGuard,
} from "./idempotency.svelte";
import type {
  MigrationEventRefreshDispatcher,
  MigrationRefreshEvent,
} from "./event-refresh-dispatcher.svelte";

/**
 * Governance settings page state module (surface map § 4.1.5 + § 4.7.8).
 *
 * Kept as a module — not folded into the page — because the version-mismatch
 * escape flow (§ 4.7.8) and the explicit-vs-effective diff computation both
 * need coverage independent of DOM. Surface map § 6 notes that page-local
 * `$state` would be enough for the trivial cases, but the mismatch dialog's
 * three-way escape (reload / discard / copy-to-clipboard) is non-trivial and
 * warrants isolation.
 *
 * Field-level rendering model (§ 4.7.8):
 * - `policy === null` at this scope → every field renders muted from
 *   `effective_policy`; a "Set here" click lifts a single field into the
 *   `overrides` map, which is what submit sends.
 * - `policy !== null` → policy fields are editable defaults; nullable ones can
 *   be reverted to inherit (which removes them from the `overrides` map).
 */

export type GovernancePolicyLoadStatus =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; data: MigrationGovernancePolicyGetResponse }
  | { status: "error"; message: string; failureType: MigrationRecoveryKey | "not_found" };

export type GovernancePolicyApplyWindowsStatus =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; items: MigrationApplyWindowResponse[] }
  | { status: "error"; message: string; failureType: MigrationRecoveryKey | "not_found" };

/**
 * Set of field keys the frontend renders an editor for. Kept as a value (not
 * only a type) so the page and tests can iterate the field list without
 * re-declaring it and the drift-guard test can assert coverage against the
 * request type.
 */
export const GOVERNANCE_POLICY_FIELD_KEYS = [
  "min_approvals_by_risk",
  "review_required_risk_levels",
  "backup_required_risk_levels",
  "backup_freshness_minutes",
  "apply_window_required_risk_levels",
  "force_apply_allowed_roles",
  "active_series_switch_allowed_roles",
  "self_approval_allowed",
  "emergency_force_apply_allowed",
  "force_apply_bypass_apply_windows",
  "event_retention_days",
  "bundle_retention_days",
  "ai_advisory_retention_days",
  "sql_preview_redaction_policy",
] as const;

export type GovernancePolicyFieldKey = (typeof GOVERNANCE_POLICY_FIELD_KEYS)[number];

/**
 * The `overrides` map holds every field the user has explicitly set at this
 * scope during the current editing session. Values are the fully-typed field
 * values, mirroring the request-type shape. A key absent from the map means
 * "inherit from effective policy" and is omitted from the PUT payload.
 */
export type GovernancePolicyOverrides = Partial<
  Pick<MigrationGovernancePolicyRequest, GovernancePolicyFieldKey>
>;

export type GovernancePolicyFieldErrors = Partial<Record<GovernancePolicyFieldKey, string>>;

// Bounds mirror the PUT /{connection_id}/governance-policy request table in
// src/docs/api/migrations.md. The backend enforces these with a 422
// GOVERNANCE_POLICY_MALFORMED; validating them here catches the same problem
// before a round-trip instead of after one.
const ROLE_SET_KEYS: readonly GovernancePolicyFieldKey[] = [
  "force_apply_allowed_roles",
  "active_series_switch_allowed_roles",
];
const RISK_LEVEL_SET_KEYS: readonly GovernancePolicyFieldKey[] = [
  "review_required_risk_levels",
  "backup_required_risk_levels",
  "apply_window_required_risk_levels",
];
const RETENTION_DAY_KEYS: readonly GovernancePolicyFieldKey[] = [
  "event_retention_days",
  "bundle_retention_days",
  "ai_advisory_retention_days",
];

export function validateGovernancePolicyOverrides(
  overrides: GovernancePolicyOverrides
): GovernancePolicyFieldErrors {
  const errors: GovernancePolicyFieldErrors = {};

  for (const key of ROLE_SET_KEYS) {
    const value = overrides[key] as string[] | undefined;
    if (value === undefined) continue;
    if (value.length < 1 || value.length > 20) {
      errors[key] = "Pick between 1 and 20 roles.";
    }
  }

  for (const key of RISK_LEVEL_SET_KEYS) {
    const value = overrides[key] as string[] | undefined;
    if (value === undefined) continue;
    if (value.length > 8) errors[key] = "Pick at most 8 risk levels.";
  }

  const freshness = overrides.backup_freshness_minutes;
  if (freshness !== undefined && (freshness < 1 || freshness > 525_600)) {
    errors.backup_freshness_minutes = "Must be between 1 and 525600 minutes.";
  }

  for (const key of RETENTION_DAY_KEYS) {
    const value = overrides[key] as number | undefined;
    if (value === undefined) continue;
    if (value < 1 || value > 3650) errors[key] = "Must be between 1 and 3650 days.";
  }

  const minApprovals = overrides.min_approvals_by_risk;
  if (minApprovals !== undefined) {
    for (const count of Object.values(minApprovals)) {
      if (count < 0 || count > 10) {
        errors.min_approvals_by_risk = "Each risk level's approval count must be 0-10.";
        break;
      }
    }
  }

  return errors;
}

export type GovernancePolicySubmitPhase =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; policy: MigrationGovernancePolicyResponse }
  | {
      kind: "version_mismatch";
      /**
       * The overrides the user submitted, preserved on the state so the
       * mismatch modal can offer "copy to clipboard" without asking the caller
       * to re-plumb them.
       */
      attempted: GovernancePolicyOverrides;
      failure: ApiFailure;
    }
  | { kind: "error"; failureType: MigrationRecoveryKey | "not_found"; failure: ApiFailure };

export interface GovernancePolicyStateSnapshot {
  connectionId: string;
  environmentId: string | null;
  policy: GovernancePolicyLoadStatus;
  windows: GovernancePolicyApplyWindowsStatus;
  overrides: GovernancePolicyOverrides;
  fieldErrors: GovernancePolicyFieldErrors;
  submit: GovernancePolicySubmitPhase;
  /**
   * The version the current in-flight submit will send as `expected_version`.
   * Null before first load; 1 when no explicit policy exists yet at this
   * scope — the backend creates new policies at version 1 and requires
   * `expected_version: 1` to assert "no prior version" on that first write.
   */
  expectedVersion: number | null;
  /** True while the initial policy+windows load is running. */
  loading: boolean;
  /** True during a background refresh triggered by an event or reload. */
  refreshing: boolean;
}

export interface GovernancePolicyFetchers {
  getPolicy: (
    connectionId: string,
    params: GetGovernancePolicyParams,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationGovernancePolicyGetResponse>>;
  updatePolicy: (
    connectionId: string,
    body: MigrationGovernancePolicyRequest,
    params: UpdateGovernancePolicyParams,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationGovernancePolicyResponse>>;
  listWindows: (
    connectionId: string,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationPaginatedList<MigrationApplyWindowResponse>>>;
  classifyFailure: (
    failure: Extract<ApiResult<unknown>, { ok: false }>
  ) => MigrationRecoveryKey | "not_found";
}

/**
 * Wire a `MigrationsApi` instance into the fetcher shape the state consumes.
 * Signals are honored by the returned promises even though the API layer does
 * not thread them through — the state guards on `signal.aborted` post-response.
 */
export function createGovernancePolicyFetchersFromApi(
  api: MigrationsApi
): GovernancePolicyFetchers {
  return {
    getPolicy: (connectionId, params) => api.getGovernancePolicy(connectionId, params),
    updatePolicy: (connectionId, body, params) =>
      api.updateGovernancePolicy(connectionId, body, params),
    listWindows: (connectionId) => api.listApplyWindows(connectionId),
    classifyFailure: (failure) =>
      api.classifyFailure(failure) as MigrationRecoveryKey | "not_found",
  };
}

export interface GovernancePolicyStateOptions {
  connectionId: string;
  environmentId?: string | null;
  fetchers: GovernancePolicyFetchers;
  /** Optional dispatcher — registers for governance_policy + apply_window. */
  eventDispatcher?: MigrationEventRefreshDispatcher;
  guard?: MigrationIdempotentSubmitGuard;
  onError?: (err: unknown) => void;
}

export interface GovernancePolicyState {
  readonly snapshot: GovernancePolicyStateSnapshot;
  readonly canSubmit: boolean;
  /** Change the environment scope and reload; `null` clears the query param. */
  setEnvironmentId(next: string | null): void;
  /** Force a reload of the policy and windows. */
  refresh(): void;
  /** Set a field override; passing `undefined` reverts the field to inherit. */
  setOverride<K extends GovernancePolicyFieldKey>(
    key: K,
    value: GovernancePolicyOverrides[K] | undefined
  ): void;
  /** Discard every pending override without resetting the loaded policy. */
  discardOverrides(): void;
  submit(): Promise<void>;
  /**
   * Reload the policy after a version mismatch, keeping the user's overrides
   * so they can review the fresh version-N chip and re-submit. Returns the
   * fresh policy for callers that want to prompt the user.
   */
  reloadAfterMismatch(): Promise<void>;
  /**
   * Discard the user's overrides after a version mismatch (the "discard my
   * changes" escape hatch from § 4.7.8).
   */
  discardAfterMismatch(): void;
  /**
   * Human-readable dump of the overrides the user attempted. The mismatch
   * modal offers this via a "Copy to clipboard" button so the user can
   * re-enter their edits into the reloaded form manually.
   */
  formatAttemptedForClipboard(): string;
  /**
   * Splice in a created/updated apply window returned by a modal so the list
   * reprojects without waiting for the event fan-out.
   */
  replaceApplyWindow(window: import("#lib/api/types.ts").MigrationApplyWindowResponse): void;
  /** Splice a deleted apply window out of the local list. */
  removeApplyWindow(windowId: string): void;
  dispose(): void;
}

function extractMessage(failure: Extract<ApiResult<unknown>, { ok: false }>): string {
  const detail = failure.error.detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && "message" in detail) {
    const m = (detail as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  return failure.error.error;
}

const IDLE_LOAD: GovernancePolicyLoadStatus = { status: "idle" };
const IDLE_WINDOWS: GovernancePolicyApplyWindowsStatus = { status: "idle" };
const IDLE_SUBMIT: GovernancePolicySubmitPhase = { kind: "idle" };

export function createGovernancePolicyState(
  options: GovernancePolicyStateOptions
): GovernancePolicyState {
  const guard = options.guard ?? createMigrationIdempotentSubmitGuard();

  let snapshot = $state<GovernancePolicyStateSnapshot>({
    connectionId: options.connectionId,
    environmentId: options.environmentId ?? null,
    policy: IDLE_LOAD,
    windows: IDLE_WINDOWS,
    overrides: {},
    fieldErrors: {},
    submit: IDLE_SUBMIT,
    expectedVersion: null,
    loading: false,
    refreshing: false,
  });

  let generation = 0;
  let policyController: AbortController | null = null;
  let windowsController: AbortController | null = null;
  let submitController: AbortController | null = null;
  let disposed = false;
  let inFlightSubmit = false;

  const unsubscribers: Array<() => void> = [];
  if (options.eventDispatcher) {
    unsubscribers.push(
      options.eventDispatcher.register({
        target: "governance_policy",
        connectionId: options.connectionId,
        handler: handleRefreshEvent,
      })
    );
    unsubscribers.push(
      options.eventDispatcher.register({
        target: "apply_window",
        connectionId: options.connectionId,
        handler: handleRefreshEvent,
      })
    );
  }

  function handleRefreshEvent(_event: MigrationRefreshEvent): void {
    // A peer edit invalidates our loaded version. Refresh both because
    // apply-windows are hosted here too and their events fire on this page.
    triggerLoad(false);
  }

  async function loadPolicy(): Promise<void> {
    policyController?.abort();
    const controller = new AbortController();
    policyController = controller;
    const genAtStart = generation;
    try {
      const params: GetGovernancePolicyParams = { include_effective: true };
      if (snapshot.environmentId) params.environment_id = snapshot.environmentId;
      const result = await options.fetchers.getPolicy(
        snapshot.connectionId,
        params,
        controller.signal
      );
      if (disposed || genAtStart !== generation) return;
      if (result.ok) {
        snapshot = {
          ...snapshot,
          policy: { status: "loaded", data: result.data },
          // No explicit policy at this scope yet: the backend creates new
          // policies at version 1 and requires expected_version: 1 on that
          // first write (see PUT /{connection_id}/governance-policy).
          expectedVersion: result.data.policy?.version ?? 1,
        };
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          policy: { status: "error", message: extractMessage(result), failureType },
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      snapshot = {
        ...snapshot,
        policy: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: "unknown",
        },
      };
      options.onError?.(err);
    } finally {
      if (policyController === controller) policyController = null;
    }
  }

  async function loadWindows(): Promise<void> {
    windowsController?.abort();
    const controller = new AbortController();
    windowsController = controller;
    const genAtStart = generation;
    try {
      const result = await options.fetchers.listWindows(snapshot.connectionId, controller.signal);
      if (disposed || genAtStart !== generation) return;
      if (result.ok) {
        snapshot = {
          ...snapshot,
          windows: { status: "loaded", items: result.data.items },
        };
      } else {
        const failureType = options.fetchers.classifyFailure(result);
        snapshot = {
          ...snapshot,
          windows: { status: "error", message: extractMessage(result), failureType },
        };
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed || genAtStart !== generation) return;
      snapshot = {
        ...snapshot,
        windows: {
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
          failureType: "unknown",
        },
      };
      options.onError?.(err);
    } finally {
      if (windowsController === controller) windowsController = null;
    }
  }

  function triggerLoad(isInitial: boolean): void {
    if (disposed) return;
    generation++;
    if (isInitial) {
      snapshot = {
        ...snapshot,
        loading: true,
        policy: { status: "loading" },
        windows: { status: "loading" },
      };
    } else {
      snapshot = { ...snapshot, refreshing: true };
    }
    void Promise.allSettled([loadPolicy(), loadWindows()]).then(() => {
      if (disposed) return;
      snapshot = { ...snapshot, loading: false, refreshing: false };
    });
  }

  function setEnvironmentId(next: string | null): void {
    if (disposed) return;
    if (snapshot.environmentId === next) return;
    snapshot = {
      ...snapshot,
      environmentId: next,
      overrides: {},
      fieldErrors: {},
      submit: IDLE_SUBMIT,
    };
    guard.clear();
    triggerLoad(true);
  }

  function setOverride<K extends GovernancePolicyFieldKey>(
    key: K,
    value: GovernancePolicyOverrides[K] | undefined
  ): void {
    if (disposed) return;
    const nextOverrides: GovernancePolicyOverrides = { ...snapshot.overrides };
    if (value === undefined) {
      delete nextOverrides[key];
    } else {
      // Cast is safe: the K constraint locks value to the request-type shape.
      (nextOverrides as Record<string, unknown>)[key] = value;
    }
    // Clearing the error phase on any edit keeps the mismatch modal open only
    // for as long as the mismatch is the current concern; a fresh edit means
    // the user has re-engaged and we should hide the modal until re-submit.
    const nextSubmit: GovernancePolicySubmitPhase =
      snapshot.submit.kind === "error" || snapshot.submit.kind === "version_mismatch"
        ? IDLE_SUBMIT
        : snapshot.submit;
    snapshot = {
      ...snapshot,
      overrides: nextOverrides,
      fieldErrors: validateGovernancePolicyOverrides(nextOverrides),
      submit: nextSubmit,
    };
  }

  function discardOverrides(): void {
    if (disposed) return;
    snapshot = { ...snapshot, overrides: {}, fieldErrors: {}, submit: IDLE_SUBMIT };
    guard.clear();
  }

  async function submit(): Promise<void> {
    if (disposed || inFlightSubmit) return;
    if (Object.keys(snapshot.overrides).length === 0) return;
    if (Object.keys(snapshot.fieldErrors).length > 0) return;
    if (snapshot.policy.status !== "loaded") return;
    if (snapshot.expectedVersion === null) return;

    inFlightSubmit = true;
    submitController?.abort();
    const controller = new AbortController();
    submitController = controller;
    const key = guard.keyForAttempt();
    const attempted: GovernancePolicyOverrides = { ...snapshot.overrides };
    const body: MigrationGovernancePolicyRequest = {
      idempotency_key: key,
      expected_version: snapshot.expectedVersion,
      ...attempted,
    };
    const params: UpdateGovernancePolicyParams = {};
    if (snapshot.environmentId) params.environment_id = snapshot.environmentId;

    snapshot = { ...snapshot, submit: { kind: "submitting" } };

    try {
      const result = await options.fetchers.updatePolicy(
        snapshot.connectionId,
        body,
        params,
        controller.signal
      );
      if (disposed || controller.signal.aborted) return;
      if (result.ok) {
        guard.clear();
        // Splice the new policy row in as the loaded snapshot so the form re-
        // reads from it; overrides are cleared because the backend now owns
        // those values and the "Set here" chips should reflect them.
        // The submit guard above already verified `policy.status === "loaded"`.
        const priorLoaded = snapshot.policy.status === "loaded" ? snapshot.policy.data : null;
        const nextLoaded: MigrationGovernancePolicyGetResponse = {
          requested_scope: priorLoaded?.requested_scope ?? {
            workspace_id: "",
            connection_id: snapshot.connectionId,
            environment_id: snapshot.environmentId,
            scope_kind: snapshot.environmentId ? "connection_environment" : "connection",
          },
          policy: result.data,
          effective_policy: priorLoaded?.effective_policy ?? null,
        };
        snapshot = {
          ...snapshot,
          policy: { status: "loaded", data: nextLoaded },
          overrides: {},
          fieldErrors: {},
          submit: { kind: "success", policy: result.data },
          expectedVersion: result.data.version,
        };
        return;
      }
      const failureType = options.fetchers.classifyFailure(result);
      if (failureType === "optimistic_concurrency_version_mismatch") {
        snapshot = {
          ...snapshot,
          submit: { kind: "version_mismatch", attempted, failure: result },
        };
        return;
      }
      snapshot = {
        ...snapshot,
        submit: { kind: "error", failureType, failure: result },
      };
    } catch (err) {
      if (controller.signal.aborted) return;
      if (disposed) return;
      snapshot = {
        ...snapshot,
        submit: {
          kind: "error",
          failureType: "unknown",
          failure: {
            ok: false,
            error: {
              error: "transport_error",
              detail: err instanceof Error ? err.message : "Network error",
              status: 0,
            },
            meta: { status: 0, headers: new Headers(), contentType: "" },
          },
        },
      };
      options.onError?.(err);
    } finally {
      inFlightSubmit = false;
      if (submitController === controller) submitController = null;
    }
  }

  async function reloadAfterMismatch(): Promise<void> {
    if (disposed) return;
    // Rotate the guard key: after mismatch the user is submitting a fresh
    // attempt against a different expected_version, and reusing the previous
    // key would let the backend confuse it with the failed one.
    guard.rotate();
    // Reset to idle before the load so the modal closes on reload success.
    snapshot = { ...snapshot, submit: IDLE_SUBMIT };
    triggerLoad(false);
    // Wait for the load to settle so callers awaiting this get the fresh
    // version before re-rendering the mismatch modal's aftermath.
    await new Promise<void>((resolve) => {
      const started = generation;
      const tick = () => {
        if (disposed) return resolve();
        if (generation === started && !snapshot.refreshing) return resolve();
        if (generation !== started) return resolve();
        setTimeout(tick, 4);
      };
      setTimeout(tick, 4);
    });
  }

  function discardAfterMismatch(): void {
    if (disposed) return;
    snapshot = { ...snapshot, overrides: {}, fieldErrors: {}, submit: IDLE_SUBMIT };
    guard.clear();
  }

  function formatAttemptedForClipboard(): string {
    const attempted =
      snapshot.submit.kind === "version_mismatch" ? snapshot.submit.attempted : snapshot.overrides;
    // JSON with sorted keys for deterministic clipboard output — the user is
    // pasting this into a new attempt or a support ticket, so stability beats
    // insertion-order noise.
    const keys = Object.keys(attempted).sort();
    const sorted: Record<string, unknown> = {};
    for (const k of keys) sorted[k] = (attempted as Record<string, unknown>)[k];
    return JSON.stringify(sorted, null, 2);
  }

  function replaceApplyWindow(window: import("#lib/api/types.ts").MigrationApplyWindowResponse): void {
    if (disposed) return;
    if (snapshot.windows.status !== "loaded") return;
    const idx = snapshot.windows.items.findIndex((w) => w.id === window.id);
    const nextItems =
      idx === -1
        ? [...snapshot.windows.items, window]
        : [
            ...snapshot.windows.items.slice(0, idx),
            window,
            ...snapshot.windows.items.slice(idx + 1),
          ];
    snapshot = { ...snapshot, windows: { status: "loaded", items: nextItems } };
  }

  function removeApplyWindow(windowId: string): void {
    if (disposed) return;
    if (snapshot.windows.status !== "loaded") return;
    snapshot = {
      ...snapshot,
      windows: {
        status: "loaded",
        items: snapshot.windows.items.filter((w) => w.id !== windowId),
      },
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    generation++;
    policyController?.abort();
    windowsController?.abort();
    submitController?.abort();
    for (const unsubscribe of unsubscribers) unsubscribe();
    unsubscribers.length = 0;
  }

  triggerLoad(true);

  return {
    get snapshot() {
      return snapshot;
    },
    get canSubmit() {
      if (inFlightSubmit) return false;
      if (snapshot.policy.status !== "loaded") return false;
      if (Object.keys(snapshot.overrides).length === 0) return false;
      if (Object.keys(snapshot.fieldErrors).length > 0) return false;
      if (snapshot.submit.kind === "submitting") return false;
      return true;
    },
    setEnvironmentId,
    refresh: () => triggerLoad(false),
    setOverride,
    discardOverrides,
    submit,
    reloadAfterMismatch,
    discardAfterMismatch,
    formatAttemptedForClipboard,
    replaceApplyWindow,
    removeApplyWindow,
    dispose,
  };
}

/**
 * Field-value getter used by the page: prefers a pending override, then the
 * loaded policy at this scope, then the effective policy. Returns `null` when
 * every source is missing (offline, effective not yet loaded), which the page
 * renders as a disabled input.
 */
export function readGovernancePolicyField<K extends GovernancePolicyFieldKey>(
  snapshot: GovernancePolicyStateSnapshot,
  key: K
): MigrationGovernancePolicyResponse[K] | undefined {
  const override = snapshot.overrides[key];
  if (override !== undefined) return override as MigrationGovernancePolicyResponse[K];
  if (snapshot.policy.status !== "loaded") return undefined;
  const scoped = snapshot.policy.data.policy?.[key];
  if (scoped !== undefined && scoped !== null) return scoped;
  return snapshot.policy.data.effective_policy?.[key];
}

/**
 * `true` when the field is either explicitly overridden in this editing
 * session or already carried on the loaded scope-specific policy — i.e. the
 * UI should present it as "Set here" (editable), not "Inherited (muted)".
 */
export function isGovernancePolicyFieldExplicit(
  snapshot: GovernancePolicyStateSnapshot,
  key: GovernancePolicyFieldKey
): boolean {
  if (snapshot.overrides[key] !== undefined) return true;
  if (snapshot.policy.status !== "loaded") return false;
  return snapshot.policy.data.policy !== null;
}

export const GOVERNANCE_POLICY_RISK_LEVELS: readonly MigrationApprovalPolicyRiskLevel[] =
  Object.freeze(["safe", "normal", "risky", "destructive", "security_sensitive"]);
