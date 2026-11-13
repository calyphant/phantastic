// src/lib/utils/migrations-error-treatment.ts
//
// The error-treatment ladder for the migrations domain (see plan/migrations/error-handling-design.md).
// ~40 documented error codes, classified into 8 treatment classes so the UI routes each one to the
// right component instead of a generic toast:
//   A inline field/banner · B guided handshake modal · C concurrency reconcile (refetch) ·
//   D hard block / explain modal · E cross-domain-owned UX (AI, backups, connection role) ·
//   F role-gating (authorization) · G not-found (reconcile local state) · H transport (network).
//
// Lives here (not in connections/[connectionId]/migrations/shared.ts) because settings/migrations/*
// pages sit outside that route subtree and need the same classifier without a relative import across
// route trees. shared.ts re-exports everything below unchanged so existing call sites don't move.

import type { ApiFailure, MigrationFailureType } from "#lib/api/index.ts";

// ─── Failure envelope helpers ──────────────────────────────────────────────

function detailObject(failure: ApiFailure): Record<string, unknown> | null {
  const d = failure.error.detail;
  return d && typeof d === "object" && !Array.isArray(d)
    ? (d as unknown as Record<string, unknown>)
    : null;
}

function detailMeta(failure: ApiFailure): Record<string, unknown> {
  const d = detailObject(failure);
  const meta = d?.meta;
  return meta && typeof meta === "object" ? (meta as Record<string, unknown>) : {};
}

/** Human-readable message from the failure, preferring the domain detail. */
export function failureMessage(failure: ApiFailure): string {
  const d = detailObject(failure);
  if (d && typeof d.message === "string" && d.message) return d.message;
  if (typeof failure.error.detail === "string" && failure.error.detail) return failure.error.detail;
  return failure.error.error || "Request failed.";
}

/** Backend hint (DomainErrorDetail.hint), if present. */
export function failureHint(failure: ApiFailure): string | null {
  const d = detailObject(failure);
  return d && typeof d.hint === "string" && d.hint ? d.hint : null;
}

/** Confirmation token delivered with confirmation_required failures. */
export function extractConfirmToken(failure: ApiFailure): string | null {
  const meta = detailMeta(failure);
  for (const key of ["confirm_token", "confirmation_token", "token"]) {
    const v = meta[key];
    if (typeof v === "string" && v) return v;
  }
  const d = detailObject(failure);
  const top = d?.confirm_token;
  return typeof top === "string" && top ? top : null;
}

// ─── Apply handshake (Class B's sub-router) ────────────────────────────────
// Interprets an apply/apply-all failure and says what the UI should do next. Kept verbatim
// from the original shared.ts — this was already a solid Class-B engine per the audit.

export type ApplyRecovery =
  | { kind: "confirm"; message: string; confirmToken: string | null }
  | { kind: "backup"; message: string }
  | { kind: "force_offer"; message: string }
  | { kind: "blocked"; title: string; message: string };

export function classifyApplyFailure(
  kind: MigrationFailureType,
  failure: ApiFailure,
  forceAllowed: boolean,
): ApplyRecovery {
  const message = failureMessage(failure);
  switch (kind) {
    case "confirmation_required":
    case "migration_safety_checks_required":
      return { kind: "confirm", message, confirmToken: extractConfirmToken(failure) };
    case "backup_required":
      return { kind: "backup", message };
    case "outside_apply_window":
      return forceAllowed
        ? { kind: "force_offer", message }
        : { kind: "blocked", title: "Outside apply window", message };
    case "apply_lock_contention":
      return {
        kind: "blocked",
        title: "Another apply is running",
        message: "Someone else holds the apply lock on this connection. Wait for it to finish and retry.",
      };
    case "unresolved_conflicts":
      return { kind: "blocked", title: "Unresolved conflicts", message: "Resolve the conflicts on this migration before applying." };
    case "pending_predecessors":
    case "parent_not_applied":
      return { kind: "blocked", title: "Earlier migrations pending", message: "Apply the preceding migrations first — this one depends on them." };
    case "syntax_validation_failed":
      return { kind: "blocked", title: "Invalid SQL", message };
    case "insufficient_privileges":
    case "insufficient_role":
      return { kind: "blocked", title: "Not permitted", message: "You don't have write privileges on this connection." };
    default:
      return { kind: "blocked", title: "Apply failed", message: failureHint(failure) ? `${message} ${failureHint(failure)}` : message };
  }
}

// ─── The treatment ladder ───────────────────────────────────────────────────

export type ReconcileAction = "refetch" | "refetch_and_diff" | "rerun_drift_check";

export type ErrorTreatment =
  | { class: "A"; kind: "inline"; message: string; field?: string }
  | { class: "B"; kind: "handshake"; recovery: ApplyRecovery }
  | { class: "C"; kind: "reconcile"; action: ReconcileAction; message: string }
  | { class: "D"; kind: "explain_modal"; title: string; message: string; nextActions?: string[] }
  | { class: "E"; kind: "cross_domain"; domain: "ai" | "backups" | "connection_role"; status?: number; message: string }
  | { class: "F"; kind: "role_gate"; message: string }
  | { class: "G"; kind: "not_found"; entity: string }
  | { class: "H"; kind: "network" };

export interface ClassifyAndRouteContext {
  /** Set when the failure came from an AI-backed call (e.g. explainConflicts) — routes on HTTP status first. */
  domain?: "ai";
  /** Whether the current actor's role is in force_apply_allowed_roles — feeds the Class B sub-router. */
  forceAllowed?: boolean;
}

const AI_STATUS_MESSAGES: Record<number, string> = {
  429: "You're out of AI quota for this workspace. Try again later, or upgrade your plan.",
  503: "AI is unavailable for this workspace right now.",
  413: "This conflict is too large for AI to explain.",
  502: "The AI provider returned an error. Try again.",
};

/** code -> treatment class, for every MigrationFailureType not handled by the apply handshake. */
const CODE_CLASS: Partial<Record<MigrationFailureType, ErrorTreatment["class"]>> = {
  // A — validation (inline, under the field/form)
  validation: "A",
  syntax_validation_failed: "A",
  unsupported_generated_by: "A",
  governance_policy_malformed: "A",
  invalid_migration_series_request: "A",
  reviewer_required: "A",
  rejection_comment_required: "A",

  // B — recoverable governance block (guided handshake)
  confirmation_required: "B",
  backup_required: "B",
  outside_apply_window: "B",
  batch_governance_input_required: "B",
  migration_safety_checks_required: "B",
  unresolved_conflicts: "B",
  pending_predecessors: "B",
  parent_not_applied: "B",

  // C — concurrency: the world moved under you, re-read
  optimistic_concurrency_version_mismatch: "C",
  promotion_drift_stale: "C",
  stale_idempotency_key: "C",
  concurrent_state_transition_conflict: "C",
  apply_lock_contention: "C",
  series_operation_lock_contention: "C",
  approval_already_resolved: "C",

  // D — hard block / terminal, explain don't alarm
  baseline_rollback_forbidden: "D",
  projected_chain_validation_failed: "D",
  promotion_bundle_invalid: "D",
  promotion_import_invalid: "D",
  promotion_environment_conflict: "D",
  notification_dispatch_permanently_failed: "D",
  series_limit_reached: "D",
  approval_not_required: "D",
  self_approval_forbidden: "D",
  duplicate_reviewer_decision: "D",
  expired_approval_request: "D",

  // E — cross-domain dependency (connection role; AI is handled before this table via ctx.domain)
  insufficient_privileges: "E",

  // F — authorization: shape the UI, 403 is the backstop
  insufficient_role: "F",

  // G — not found: someone else deleted it, reconcile local state
  connection_not_found: "G",
  not_found: "G",
  migration_not_found: "G",
  approval_request_not_found: "G",
  apply_window_not_found: "G",
  force_audit_not_found: "G",
  migration_event_not_found: "G",
  notification_not_found: "G",
  promotion_environment_not_found: "G",
  promotion_bundle_not_found: "G",
};

const NOT_FOUND_ENTITY: Partial<Record<MigrationFailureType, string>> = {
  connection_not_found: "connection",
  not_found: "record",
  migration_not_found: "migration",
  approval_request_not_found: "approval request",
  apply_window_not_found: "apply window",
  force_audit_not_found: "force-apply audit",
  migration_event_not_found: "governance event",
  notification_not_found: "notification",
  promotion_environment_not_found: "environment",
  promotion_bundle_not_found: "promotion bundle",
};

const RECONCILE_ACTION: Partial<Record<MigrationFailureType, ReconcileAction>> = {
  optimistic_concurrency_version_mismatch: "refetch_and_diff",
  promotion_drift_stale: "rerun_drift_check",
  stale_idempotency_key: "refetch",
  concurrent_state_transition_conflict: "refetch",
  apply_lock_contention: "refetch",
  series_operation_lock_contention: "refetch",
  approval_already_resolved: "refetch",
};

const DEFAULT_EXPLAIN_TITLES: Partial<Record<MigrationFailureType, string>> = {
  baseline_rollback_forbidden: "This is the baseline — it can't be rolled back",
  projected_chain_validation_failed: "Batch validation failed",
  promotion_bundle_invalid: "Promotion bundle is invalid",
  promotion_import_invalid: "Import failed",
  promotion_environment_conflict: "Environment conflict",
  notification_dispatch_permanently_failed: "Notification couldn't be delivered",
  series_limit_reached: "Branch limit reached",
  approval_not_required: "Approval isn't required for this migration",
  self_approval_forbidden: "You can't approve your own request",
  duplicate_reviewer_decision: "You've already reviewed this request",
  expired_approval_request: "This approval request expired",
};

const NEXT_ACTIONS: Partial<Record<MigrationFailureType, string[]>> = {
  series_limit_reached: ["Archive or merge an existing branch, then try again."],
  expired_approval_request: ["Create a new approval request."],
};

/**
 * The single entry point for routing a migrations `ApiFailure` to a UI treatment. Apply/apply-all
 * failures should still go through `classifyApplyFailure` directly for the full handshake (confirm
 * token, force-offer, etc.) — this function's Class B branch wraps that same router for callers that
 * want one uniform return type across all 8 classes.
 */
export function classifyAndRoute(
  failure: ApiFailure,
  classify: (failure: ApiFailure) => MigrationFailureType,
  ctx: ClassifyAndRouteContext = {},
): ErrorTreatment {
  if (ctx.domain === "ai") {
    const status = failure.meta.status;
    const message = AI_STATUS_MESSAGES[status] ?? failureMessage(failure);
    return { class: "E", kind: "cross_domain", domain: "ai", status, message };
  }

  const kind = classify(failure);

  if (kind === "insufficient_privileges") {
    return {
      class: "E",
      kind: "cross_domain",
      domain: "connection_role",
      message: "This connection's database role is read-only.",
    };
  }

  const cls = CODE_CLASS[kind];

  switch (cls) {
    case "A":
      return { class: "A", kind: "inline", message: failureMessage(failure) };
    case "B":
      return { class: "B", kind: "handshake", recovery: classifyApplyFailure(kind, failure, ctx.forceAllowed ?? false) };
    case "C":
      return {
        class: "C",
        kind: "reconcile",
        action: RECONCILE_ACTION[kind] ?? "refetch",
        message: failureMessage(failure),
      };
    case "D":
      return {
        class: "D",
        kind: "explain_modal",
        title: DEFAULT_EXPLAIN_TITLES[kind] ?? "Couldn't complete that action",
        message: failureMessage(failure),
        nextActions: NEXT_ACTIONS[kind],
      };
    case "F":
      return { class: "F", kind: "role_gate", message: "You don't have the required role for this action." };
    case "G":
      return { class: "G", kind: "not_found", entity: NOT_FOUND_ENTITY[kind] ?? "record" };
    default:
      return {
        class: "D",
        kind: "explain_modal",
        title: "Something went wrong",
        message: failureMessage(failure),
      };
  }
}
