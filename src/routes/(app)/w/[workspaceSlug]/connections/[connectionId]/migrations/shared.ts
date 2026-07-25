// Shared helpers for the migrations page family.
// Everything here works against the real MigrationsApi surface
// (MigrationResponse, MigrationConflictsResponse, DomainErrorDetail).

import type {
  ApiFailure,
  MigrationFailureType,
  MigrationResponse,
  MigrationRiskLevel,
} from "$lib/api";

// ─── Display state ─────────────────────────────────────────────────────────
// Collapses the response's overlapping status fields into one render state.
// Precedence: hard blockers (invalid SQL, conflict) > execution outcome > archive.

export type MigrationDisplayState =
  | "applied"
  | "pending"
  | "failed"
  | "conflicted"
  | "invalid"
  | "skipped"
  | "superseded"
  | "archived";

export function displayState(m: MigrationResponse): MigrationDisplayState {
  if (m.applied || m.execution_status === "applied") return "applied";
  if (m.has_conflict) return "conflicted";
  if (m.syntax_valid === false) return "invalid";
  if (m.execution_status === "failed") return "failed";
  if (m.execution_status === "skipped") return "skipped";
  if (m.execution_status === "superseded") return "superseded";
  if (m.is_archived_series || m.series_status === "archived") return "archived";
  return "pending";
}

export const STATE_LABELS: Record<MigrationDisplayState, string> = {
  applied: "Applied",
  pending: "Pending",
  failed: "Failed",
  conflicted: "Conflicted",
  invalid: "Invalid SQL",
  skipped: "Skipped",
  superseded: "Superseded",
  archived: "Archived",
};

/** Pending on the active series — what apply-all will run. */
export function isActionablePending(m: MigrationResponse): boolean {
  return (
    displayState(m) === "pending" &&
    m.is_archived_series !== true &&
    m.series_status !== "archived" &&
    (m.is_active_series !== false || m.series_id === null)
  );
}

export const RISK_LABELS: Record<MigrationRiskLevel, string> = {
  normal: "Normal risk",
  elevated: "Elevated risk",
  high: "High risk",
  critical: "Critical risk",
};

export const GENERATED_BY_LABELS: Record<string, string> = {
  manual: "Manual",
  diff: "Diff",
  ai: "AI",
  auto_migration: "Auto",
  restore: "Restore",
};

// ─── Formatters ────────────────────────────────────────────────────────────

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtDateLong(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtVersion(v: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})_?(\d{2})(\d{2})/.exec(v);
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : v;
}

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

// ─── Apply handshake ───────────────────────────────────────────────────────
// Interprets an apply/apply-all failure and says what the UI should do next.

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

// ─── Misc ──────────────────────────────────────────────────────────────────

/** Split SQL into top-level statements (for the split-resolution UI). Naive on
 *  purpose: good enough for numbering statements the backend indexes the same way. */
export function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
