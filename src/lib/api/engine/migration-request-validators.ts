import type {
  ApplyMigrationRequest,
  MigrationApplyWindowPatchRequest,
  MigrationApprovalReviewRequest,
  MigrationEnvironmentPatchRequest,
  MigrationGovernancePolicyRequest,
  MigrationRetentionRequest,
  MigrationSeriesPatchRequest,
  ResolveMigrationRequest,
} from "../types";

// Canonical client-side enforcement of the conditional-required rules the
// migrations API doc (src/docs/api/migrations.md) validates at 422. Pure
// functions; no state, no I/O. Wire from the store that builds each request
// body — a failed validation short-circuits the submit before a round-trip.
//
// Signatures return `ok: true` or `ok: false` with the offending `field` and
// a short `message` suitable for surfacing in an inline form error. Fields
// use the wire name (snake_case) so the message can point directly at the
// backend contract.

export type ValidationOk = { ok: true };
export type ValidationErr = { ok: false; field: string; message: string };
export type ValidationResult = ValidationOk | ValidationErr;

const OK: ValidationOk = { ok: true };

function err(field: string, message: string): ValidationErr {
  return { ok: false, field, message };
}

function isNonBlankString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

// § POST /{migration_id}/approval-reviews — comment required for rejection.
export function validateApprovalReviewRequest(
  body: MigrationApprovalReviewRequest
): ValidationResult {
  if (body.decision === "rejected" && !isNonBlankString(body.comment)) {
    return err("comment", "A comment is required when rejecting an approval request.");
  }
  return OK;
}

// § POST /{migration_id}/apply and § POST /{connection_id}/apply-all —
// force_reason required when force_apply is true.
export function validateApplyRequest(body: ApplyMigrationRequest): ValidationResult {
  if (body.force_apply === true && !isNonBlankString(body.force_reason)) {
    return err("force_reason", "A reason is required when force-applying a migration.");
  }
  return OK;
}

// § POST /{migration_id}/resolve — target_migration_id required for rebase
// and squash; split_groups required (and non-empty per doc, 2-100) for split.
export function validateResolveRequest(body: ResolveMigrationRequest): ValidationResult {
  if (
    (body.strategy === "rebase" || body.strategy === "squash") &&
    !isNonBlankString(body.target_migration_id ?? undefined)
  ) {
    return err(
      "target_migration_id",
      "A target migration is required for rebase and squash resolutions."
    );
  }
  if (body.strategy === "split") {
    const groups = body.split_groups ?? [];
    if (groups.length < 2 || groups.length > 100) {
      return err("split_groups", "Split requires between 2 and 100 groups.");
    }
    for (const group of groups) {
      if (!isNonBlankString(group.label)) {
        return err("split_groups", "Every split group needs a non-blank label.");
      }
      if (!Array.isArray(group.statement_indexes) || group.statement_indexes.length === 0) {
        return err("split_groups", "Every split group needs at least one statement index.");
      }
    }
  }
  return OK;
}

// § PATCH /{connection_id}/force-audits/{audit_id}/retention and
// § PATCH /{connection_id}/events/{event_id}/retention — at least one of
// `retention_hold` or `retained_until` must be present.
export function validateRetentionRequest(body: MigrationRetentionRequest): ValidationResult {
  const hasHold = body.retention_hold !== undefined;
  const hasUntil = body.retained_until !== undefined;
  if (!hasHold && !hasUntil) {
    return err("retention_hold", "Provide retention_hold or retained_until (or both).");
  }
  return OK;
}

// § PATCH /{connection_id}/apply-windows/{window_id} — at least one field
// besides `idempotency_key` must be provided.
export function validateApplyWindowPatchRequest(
  body: MigrationApplyWindowPatchRequest
): ValidationResult {
  const { idempotency_key: _key, ...rest } = body;
  if (Object.keys(rest).length === 0) {
    return err("body", "Provide at least one field to update the apply window.");
  }
  return OK;
}

// § PUT /{connection_id}/governance-policy — at least one policy field
// besides `idempotency_key` and `expected_version`.
export function validateGovernancePolicyRequest(
  body: MigrationGovernancePolicyRequest
): ValidationResult {
  const { idempotency_key: _k, expected_version: _v, ...rest } = body;
  if (Object.keys(rest).length === 0) {
    return err("body", "Provide at least one policy field to update.");
  }
  return OK;
}

// § PATCH /environments/{environment_id} — at least one field required;
// sending an empty body returns 422 per doc.
export function validateEnvironmentPatchRequest(
  body: MigrationEnvironmentPatchRequest
): ValidationResult {
  if (Object.keys(body).length === 0) {
    return err("body", "Provide at least one field to update the environment.");
  }
  return OK;
}

// § PATCH /{connection_id}/series/{series_id} — at least one of `name`,
// `description`, or `retention_hold` must be provided (`idempotency_key`
// alone returns 422).
export function validateSeriesPatchRequest(body: MigrationSeriesPatchRequest): ValidationResult {
  const hasContent =
    body.name !== undefined || body.description !== undefined || body.retention_hold !== undefined;
  if (!hasContent) {
    return err("body", "Provide name, description, or retention_hold to update the series.");
  }
  return OK;
}
