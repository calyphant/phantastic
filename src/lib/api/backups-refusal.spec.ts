import { describe, expect, it } from "vitest";
import {
  classifyBackupFailure,
  toApiError,
  type BackupErrorCode,
  type BackupFailure,
} from "#lib/api/index.ts";

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  toApiError(body, new Response(null, { status, headers }));

const envelope = (code: string, detail: Record<string, unknown> = {}) => ({
  error: detail.message ?? code,
  code,
  detail: { code, message: detail.message ?? code, ...detail },
  request_id: "req-bkp-1",
});

// Compile-time check that every declared `BackupErrorCode` is listed here so a backend addition
// forces placement in `classifyBackupFailure` rather than drifting silently.
const ALL_BACKUP_CODES = [
  "NO_WORKSPACE",
  "BACKUP_FORMAT_INVALID",
  "BACKUP_FORMAT_UNSUPPORTED",
  "BACKUP_FILE_MISSING",
  "BACKUP_PART_INVALID",
  "BACKUP_REQUEST_INVALID",
  "SCHEDULE_INTERVAL_TOO_SHORT",
  "CRON_INVALID",
  "STORAGE_LIMIT_REACHED",
  "BACKUP_COUNT_LIMIT_REACHED",
  "BANDWIDTH_LIMIT_REACHED",
  "ENTITLEMENT_EXCEEDED",
  "CONNECTION_NOT_FOUND",
  "BACKUP_NOT_FOUND",
  "RESTORE_SESSION_NOT_FOUND",
  "RESTORE_JOB_NOT_FOUND",
  "SCHEDULE_NOT_FOUND",
  "STORAGE_NOT_CONFIGURED",
  "BACKUP_IN_PROGRESS",
  "BACKUP_EXCEEDS_OBJECT_SIZE",
  "BACKUP_EXCEEDS_PART_CEILING",
  "EXTERNAL_STORAGE_LIMIT_EXCEEDED",
  "BACKUP_NOT_COMPLETED",
  "DATABASE_LOCKED",
  "RESTORE_INITIALIZING",
  "RESTORE_SESSION_STATE_INVALID",
  "RESTORE_PROPOSAL_STALE",
  "IDEMPOTENCY_KEY_REUSED",
  "RESTORE_SESSION_TRANSITION_INVALID",
  "RESTORE_LOCK_CONTENTION",
  "PRE_REWIND_SNAPSHOT_REQUIRED",
  "REWIND_SIMULATION_UNAVAILABLE",
  "SCHEMA_RECONCILIATION_REQUIRED",
  "RESTORE_TABLE_MISSING_LIVE",
  "BACKUP_IMPORT_TOO_LARGE",
  "BACKUP_IMPORT_INVALID",
  "RESTORE_PROPOSAL_INVALID",
  "RESTORE_DRILL_UNSUPPORTED",
  "SNAPSHOT_ACK_MISMATCH",
  "STORAGE_CONFIG_INVALID",
  "REWIND_ANCHOR_REQUIRED",
  "CONFLICT_STRATEGY_REQUIRED",
  "TABLE_FILTER_NOT_ALLOWED",
  "TABLE_SELECTION_REQUIRED",
  "RECONCILIATION_INPUT_REQUIRED",
  "INVALID_CAST_TYPE",
  "RECREATE_NOT_POSSIBLE",
  "WORKSPACE_BACKUP_LIMIT_REACHED",
  "RESTORE_DRILL_RATE_LIMITED",
  "STORAGE_DELETE_FAILED",
  "DATABASE_UNREACHABLE",
  "LIVE_SCHEMA_UNAVAILABLE",
  "PRE_RESTORE_SNAPSHOT_FAILED",
  "RESTORE_LEASE_UNAVAILABLE",
  "HTTP_ERROR",
] as const satisfies readonly BackupErrorCode[];

type Exhaustive<Listed, Declared> = [Exclude<Declared, Listed>] extends [never] ? true : never;
const exhaustive: Exhaustive<(typeof ALL_BACKUP_CODES)[number], BackupErrorCode> = true;
void exhaustive;

describe("classifyBackupFailure", () => {
  it.each(ALL_BACKUP_CODES)("maps declared BackupErrorCode %s without falling to other", (code) => {
    const failure = classifyBackupFailure(answer(409, envelope(code)));
    expect(failure.kind).not.toBe("other");
    expect(failure.code).toBe(code);
  });

  it("extracts admission payload with suggested_deletions and recovery_window_after", () => {
    const failure = classifyBackupFailure(
      answer(
        409,
        envelope("EXTERNAL_STORAGE_LIMIT_EXCEEDED", {
          message: "Self-imposed cap exceeded",
          current_usage_bytes: 9_000,
          limit_bytes: 10_000,
          estimated_size_bytes: 2_000,
          suggested_deletions: [
            {
              backup_id: "bkp-1",
              label: "old-daily",
              size_bytes: 3_000,
              created_at: "2026-11-01T00:00:00+00:00",
            },
          ],
          recovery_window_after: {
            oldest: "2026-11-15T00:00:00+00:00",
            newest: "2026-12-30T00:00:00+00:00",
          },
        })
      )
    );
    expect(failure).toEqual<BackupFailure>({
      kind: "admission",
      code: "EXTERNAL_STORAGE_LIMIT_EXCEEDED",
      message: "Self-imposed cap exceeded",
      status: 409,
      admission: {
        estimatedSizeBytes: 2_000,
        maxObjectSizeBytes: null,
        estimatedParts: null,
        maxParts: null,
        currentUsageBytes: 9_000,
        limitBytes: 10_000,
        suggestedDeletions: [
          {
            backupId: "bkp-1",
            label: "old-daily",
            sizeBytes: 3_000,
            createdAt: "2026-11-01T00:00:00+00:00",
          },
        ],
        recoveryWindowAfter: {
          oldest: "2026-11-15T00:00:00+00:00",
          newest: "2026-12-30T00:00:00+00:00",
        },
      },
    });
  });

  it("maps 502 STORAGE_DELETE_FAILED, 503 RESTORE_LEASE_UNAVAILABLE, and restore states distinctly", () => {
    expect(
      classifyBackupFailure(
        answer(502, envelope("STORAGE_DELETE_FAILED", { failed_parts: 2, message: "Part failed" }))
      )
    ).toEqual({
      kind: "delete_partial",
      code: "STORAGE_DELETE_FAILED",
      message: "Part failed",
      failedParts: 2,
    });

    expect(
      classifyBackupFailure(
        answer(
          503,
          envelope("RESTORE_LEASE_UNAVAILABLE", { message: "Redis lock service unreachable" })
        )
      )
    ).toEqual({
      kind: "lease_unavailable",
      code: "RESTORE_LEASE_UNAVAILABLE",
      message: "Redis lock service unreachable",
    });

    expect(
      classifyBackupFailure(
        answer(409, envelope("RESTORE_PROPOSAL_STALE", { message: "Schema drifted" }))
      )
    ).toEqual({
      kind: "proposal_stale",
      code: "RESTORE_PROPOSAL_STALE",
      message: "Schema drifted",
    });

    expect(
      classifyBackupFailure(
        answer(409, envelope("RESTORE_LOCK_CONTENTION", { message: "Apply lease held" }))
      )
    ).toEqual({
      kind: "lock_contention",
      code: "RESTORE_LOCK_CONTENTION",
      message: "Apply lease held",
    });

    expect(
      classifyBackupFailure(
        answer(
          409,
          envelope("RESTORE_TABLE_MISSING_LIVE", {
            message: "Target tables missing",
            missing_tables: ["public.orders"],
          })
        )
      )
    ).toEqual({
      kind: "table_missing_live",
      code: "RESTORE_TABLE_MISSING_LIVE",
      message: "Target tables missing",
      missingTables: ["public.orders"],
    });
  });

  it("handles 429 Retry-After, 403 role/access, 403 ENTITLEMENT_EXCEEDED, and unknown future codes", () => {
    expect(
      classifyBackupFailure(
        answer(429, envelope("RATE_LIMITED", { message: "Slow down" }), { "retry-after": "15" })
      )
    ).toEqual({
      kind: "rate_limited",
      code: "RATE_LIMITED",
      message: "Slow down",
      retryAfter: 15,
    });

    expect(
      classifyBackupFailure(
        answer(
          403,
          envelope("INSUFFICIENT_ROLE", {
            required_role: "admin",
            current_role: "editor",
            allowed_roles: ["owner", "admin"],
          })
        )
      )
    ).toMatchObject({ kind: "role", allowedRoles: ["owner", "admin"] });

    expect(
      classifyBackupFailure(
        answer(403, envelope("READ_ONLY_CONNECTION", { hint: "Use a writable role" }))
      )
    ).toMatchObject({ kind: "access", code: "READ_ONLY_CONNECTION", hint: "Use a writable role" });

    expect(
      classifyBackupFailure(
        answer(403, envelope("ENTITLEMENT_EXCEEDED", { message: "Upgrade for rewind" }))
      )
    ).toEqual({
      kind: "entitlement",
      code: "ENTITLEMENT_EXCEEDED",
      message: "Upgrade for rewind",
      status: 403,
    });

    expect(
      classifyBackupFailure(
        answer(418, envelope("FUTURE_BACKUP_CODE", { message: "Server future message" }))
      )
    ).toEqual({
      kind: "other",
      code: "FUTURE_BACKUP_CODE",
      message: "Server future message",
      status: 418,
    });

    expect(classifyBackupFailure(new Error("boom"))).toEqual({
      kind: "other",
      code: "unknown",
      message: "boom",
      status: 0,
    });
  });
});
