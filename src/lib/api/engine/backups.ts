import type { ApiClient } from "../client";
import type {
  ApiResult,
  BackupsAcknowledgeRestoreSnapshotRequest,
  BackupsAdmissionPayload,
  BackupsCreateBackupRequest,
  BackupsCreateBackupResponse,
  BackupsCreateRestoreSessionRequest,
  BackupsDeleteBackupResponse,
  BackupsDeleteScheduleResponse,
  BackupsDiffBackupsRequest,
  BackupsDiffBackupsResponse,
  BackupsDisableStorageResponse,
  BackupsDownloadResponse,
  BackupsFailureType,
  BackupsGetBackupResponse,
  BackupsGetStorageResponse,
  BackupsHealthResponse,
  BackupsImportBackupParams,
  BackupsImportBackupResponse,
  BackupsListBackupsParams,
  BackupsListBackupsResponse,
  BackupsPutStorageRequest,
  BackupsRestoreBackupRequest,
  BackupsRestoreJobStatusResponse,
  BackupsRestoreProposalResponse,
  BackupsRestoreSessionJobResponse,
  BackupsRestoreSessionResponse,
  BackupsRotateStorageCredentialsRequest,
  BackupsScheduleRequest,
  BackupsScheduleResponse,
  BackupsScheduleSummaryResponse,
  BackupsSetStorageLimitRequest,
  BackupsSetStorageLimitResponse,
  BackupsSimulateRewindResponse,
  BackupsStartRestoreSessionRequest,
  BackupsStorageConfig,
  BackupsStorageSummaryResponse,
  BackupsTriggerDrillResponse,
  ApiFailure,
} from "../types";

const BACKUPS_BASE = "/backups";

// Typed against src/docs/api/backups.md (changelog 2026-09-13). One method per
// documented route: 10 legacy backup/schedule routes, 9 RestoreSession routes
// (proposal → sessions → preflight → start → snapshot → snapshot-ack →
// simulate-rewind → abort, plus import), 6 BYO-S3 storage routes, and 2
// health/drill routes. The doc is read-only — contract questions go to the
// user, never into doc edits.
export class BackupsApi {
  constructor(private readonly client: ApiClient) {}

  listBackups(
    connectionId: string,
    params: BackupsListBackupsParams = {},
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsListBackupsResponse>> {
    return this.client.request<BackupsListBackupsResponse>(
      `${BACKUPS_BASE}/${connectionId}${queryString(params)}`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  createBackup(
    connectionId: string,
    body: BackupsCreateBackupRequest,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsCreateBackupResponse>> {
    return this.client.request<BackupsCreateBackupResponse>(`${BACKUPS_BASE}/${connectionId}`, {
      method: "POST",
      body,
      token: accessToken,
      auth: accessToken === undefined,
      signal,
      expectedStatuses: [202],
    });
  }

  // ── Detail (viewer, typed projection of BackupRecord — no raw meta) ────────
  // Superset of a list row: table_count/row_count_total/pg_version + storage_id
  // on top of privilege_warnings / unreachable_since. Route is registered after
  // `.../schedule` on the backend so literal `schedule` is not parsed as a
  // backup_id UUID. Use this for drawers/detail pages — never fan out list
  // rows into N+1 detail fetches.
  getBackup(
    connectionId: string,
    backupId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsGetBackupResponse>> {
    return this.client.request<BackupsGetBackupResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  // ── RestoreSession: proposal (viewer, read-only, no role escalation) ──────
  // Re-fetch on every entry to the restore flow — the live schema can drift.
  // For the ?format=sql plain-text rendering use getRestoreProposalAsSql.
  getRestoreProposal(
    connectionId: string,
    backupId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsRestoreProposalResponse>> {
    return this.client.request<BackupsRestoreProposalResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}/restore-proposal`,
      {
        method: "POST",
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  // Same route with ?format=sql: returns text/plain (every operation's
  // preview_sql), not JSON — so it bypasses client.request() like other raw
  // responses and hands the caller the Response to read as text.
  getRestoreProposalAsSql(
    connectionId: string,
    backupId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<Response> {
    const headers = new Headers();
    const token = accessToken === undefined ? this.client.accessToken() : accessToken;
    if (token) headers.set("Authorization", `Bearer ${token}`);
    headers.set("ngrok-skip-browser-warning", "true");
    return fetch(
      this.client.url(`${BACKUPS_BASE}/${connectionId}/${backupId}/restore-proposal?format=sql`),
      { method: "POST", headers, signal }
    );
  }

  // ── RestoreSession: create (editor; escalates to admin for ────────────────
  // rewind_then_restore, or diff_and_reconcile with a lossy/destructive delta)
  // Persist the returned id immediately — no endpoint lists/searches sessions.
  createRestoreSession(
    connectionId: string,
    backupId: string,
    body: BackupsCreateRestoreSessionRequest,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsRestoreSessionResponse>> {
    return this.client.request<BackupsRestoreSessionResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}/restore-sessions`,
      {
        method: "POST",
        body,
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [201],
      }
    );
  }

  // ── RestoreSession: preflight (proposed → preflighted, background job) ────
  // Poll GET /restore/{job_id}/status for COMPLETED before the next step. A
  // 409 RESTORE_LOCK_CONTENTION means retry shortly, not a fatal error.
  preflightRestoreSession(
    restoreSessionId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsRestoreSessionJobResponse>> {
    return this.client.request<BackupsRestoreSessionJobResponse>(
      `${BACKUPS_BASE}/restore-sessions/${restoreSessionId}/preflight`,
      {
        method: "POST",
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [202],
      }
    );
  }

  // ── RestoreSession: start (→ applying, enqueues the executor) ─────────────
  // rewind_then_restore requires snapshot_downloaded; handpick /
  // diff_and_reconcile accept preflighted or snapshot_downloaded. Validate
  // reconciliation completeness client-side from requires_input first.
  startRestoreSession(
    restoreSessionId: string,
    body: BackupsStartRestoreSessionRequest,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsRestoreSessionJobResponse>> {
    return this.client.request<BackupsRestoreSessionJobResponse>(
      `${BACKUPS_BASE}/restore-sessions/${restoreSessionId}/start`,
      {
        method: "POST",
        body,
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [202],
      }
    );
  }

  // ── RestoreSession: stage snapshot (preflighted → snapshot_staged) ─────────
  // Synchronous, blocking — runs the backup inline (server timeout 14,000s).
  // Mandatory for rewind_then_restore; optional but recommended otherwise.
  // The snapshot's own backup id/checksum/size are NOT in this response: find
  // the snapshot record by matching backups[].label against
  // `pre-restore-{restore_session_id.hex[:8]}` (first 8 hex chars, no dashes).
  stageRestoreSnapshot(
    restoreSessionId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsRestoreSessionResponse>> {
    return this.client.request<BackupsRestoreSessionResponse>(
      `${BACKUPS_BASE}/restore-sessions/${restoreSessionId}/snapshot`,
      {
        method: "POST",
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  // ── RestoreSession: acknowledge snapshot (→ snapshot_downloaded) ───────────
  // No minimum role beyond workspace membership. Download the staged snapshot
  // bytes, compute SHA-256 + byte length client-side, and send them here —
  // the loud-UX checkpoint start() requires. 422 means re-download, not retry.
  acknowledgeRestoreSnapshot(
    restoreSessionId: string,
    body: BackupsAcknowledgeRestoreSnapshotRequest,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsRestoreSessionResponse>> {
    return this.client.request<BackupsRestoreSessionResponse>(
      `${BACKUPS_BASE}/restore-sessions/${restoreSessionId}/snapshot-ack`,
      {
        method: "POST",
        body,
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  // ── RestoreSession: simulate rewind (admin, dry-run, no writes) ────────────
  // Requires a staged pre-rewind snapshot. Safe to repeat — no side effects.
  // Treat any 500 as "the rewind plan cannot be computed" and fall back to
  // diff_and_reconcile or handpick. Never present projection_complete=false
  // output as a guarantee.
  simulateRewind(
    restoreSessionId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsSimulateRewindResponse>> {
    return this.client.request<BackupsSimulateRewindResponse>(
      `${BACKUPS_BASE}/restore-sessions/${restoreSessionId}/simulate-rewind`,
      {
        method: "POST",
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  // ── RestoreSession: abort (editor, persistent "Cancel restore" action) ─────
  // Terminal — no resume; a retry needs a new session. A missing/unknown id
  // returns 409 RESTORE_SESSION_TRANSITION_INVALID here, NOT 404.
  abortRestoreSession(
    restoreSessionId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsRestoreSessionResponse>> {
    return this.client.request<BackupsRestoreSessionResponse>(
      `${BACKUPS_BASE}/restore-sessions/${restoreSessionId}/abort`,
      {
        method: "POST",
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  // ── Import (editor, multipart ≤ 5 MiB .calyph) ─────────────────────────────
  // The undo path for expired snapshots. The new record is completed
  // immediately — refresh the list, no polling. 422 detail is a raw
  // parse/validation message: display it directly.
  importBackup(
    params: BackupsImportBackupParams,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsImportBackupResponse>> {
    const form = new FormData();
    form.set("connection_id", params.connection_id);
    form.set("file", params.file);
    return this.client.request<BackupsImportBackupResponse>(`${BACKUPS_BASE}/import`, {
      method: "POST",
      body: form,
      token: accessToken,
      auth: accessToken === undefined,
      signal,
      expectedStatuses: [201],
    });
  }

  // ── Legacy restore (admin, two-phase: scan then execute) ───────────────────
  // Phase 1 (no strategy): dry-run conflict scan, returns conflict report +
  // restore_session_id via the polled job result — nothing is written. Phase 2
  // (strategy + session id): executes with the chosen strategy. Both phases
  // return 202 + job immediately; poll getRestoreJobStatus for the outcome.
  // For format "calyph" with a drifted live schema, expect 409 with
  // detail.code "SCHEMA_RECONCILIATION_REQUIRED" + detail.proposal — hand off
  // to the RestoreSession flow instead of retrying here.
  restoreBackup(
    connectionId: string,
    backupId: string,
    body: BackupsRestoreBackupRequest = {},
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsRestoreJobStatusResponse>> {
    return this.client.request<BackupsRestoreJobStatusResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}/restore`,
      {
        method: "POST",
        body,
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [202],
      }
    );
  }

  getRestoreJobStatus(
    jobId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsRestoreJobStatusResponse>> {
    return this.client.request<BackupsRestoreJobStatusResponse>(
      `${BACKUPS_BASE}/restore/${jobId}/status`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  // ── Download: presigned-URL mode (managed pool + verify_ssl=True BYO-S3) ───
  // Inspect the response Content-Type before parsing: application/json →
  // follow url (expires in expires_in=3600s); application/gzip → the body IS
  // the bytes — use downloadBackupBytes for that proxied-stream mode instead.
  // Plain external downloads never consume monthly egress; managed + proxied
  // downloads do (402 when the quota is exceeded).
  downloadBackup(
    connectionId: string,
    backupId: string,
    part = 1,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsDownloadResponse>> {
    return this.client.request<BackupsDownloadResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}/download${queryString({ part })}`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  // ── Download: proxied-stream mode (BYO-S3 with verify_ssl=False) ───────────
  // Streams application/gzip bytes through the backend (the browser cannot
  // follow a presigned URL to a self-signed endpoint). Counts against monthly
  // egress like a managed download. Caller pipes the body to a file; honor
  // Content-Disposition: attachment; filename="{backup_id}_{part}.gz".
  downloadBackupBytes(
    connectionId: string,
    backupId: string,
    part = 1,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<Response> {
    const headers = new Headers();
    const token = accessToken === undefined ? this.client.accessToken() : accessToken;
    if (token) headers.set("Authorization", `Bearer ${token}`);
    headers.set("ngrok-skip-browser-warning", "true");
    return fetch(
      this.client.url(
        `${BACKUPS_BASE}/${connectionId}/${backupId}/download${queryString({ part })}`
      ),
      { headers, signal }
    );
  }

  diffBackups(
    connectionId: string,
    body: BackupsDiffBackupsRequest,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsDiffBackupsResponse>> {
    return this.client.request<BackupsDiffBackupsResponse>(`${BACKUPS_BASE}/${connectionId}/diff`, {
      method: "POST",
      body,
      token: accessToken,
      auth: accessToken === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  // ── Delete: objects + record together ──────────────────────────────────────
  // 204 removes the row. 502 means storage deletes failed and the record is
  // PRESERVED for retry — surface "retry once storage is reachable", never
  // treat it as permanently failed.
  deleteBackup(
    connectionId: string,
    backupId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsDeleteBackupResponse>> {
    return this.client.request<BackupsDeleteBackupResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}`,
      {
        method: "DELETE",
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [204],
      }
    );
  }

  createOrUpdateSchedule(
    connectionId: string,
    body: BackupsScheduleRequest,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsScheduleSummaryResponse>> {
    return this.client.request<BackupsScheduleSummaryResponse>(
      `${BACKUPS_BASE}/${connectionId}/schedule`,
      {
        method: "POST",
        body,
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [201],
      }
    );
  }

  getSchedule(
    connectionId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsScheduleResponse>> {
    return this.client.request<BackupsScheduleResponse>(
      `${BACKUPS_BASE}/${connectionId}/schedule`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  deleteSchedule(
    connectionId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsDeleteScheduleResponse>> {
    return this.client.request<BackupsDeleteScheduleResponse>(
      `${BACKUPS_BASE}/${connectionId}/schedule`,
      {
        method: "DELETE",
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [204],
      }
    );
  }

  // ── Storage: read current BYO-S3 config + policy (admin) ───────────────────
  // enabled=false → managed pool; show the setup form. enabled=true → show
  // "connected to {provider}:{bucket}" with rotate-credentials + disable.
  getStorage(
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsGetStorageResponse>> {
    return this.client.request<BackupsGetStorageResponse>(`${BACKUPS_BASE}/storage`, {
      token: accessToken,
      auth: accessToken === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  // ── Storage: set or relocate BYO-S3 (admin) ────────────────────────────────
  // Every non-idempotent call inserts a new immutable location row and retires
  // the old one; identical location fields short-circuit to credential
  // rotation. Warn that new backups move, existing ones keep their pinned
  // locations. 422 detail carries the probe failure — surface it verbatim.
  putStorage(
    body: BackupsPutStorageRequest,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsStorageConfig>> {
    return this.client.request<BackupsStorageConfig>(`${BACKUPS_BASE}/storage`, {
      method: "PUT",
      body,
      token: accessToken,
      auth: accessToken === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  // ── Storage: rotate credentials in place (admin) ───────────────────────────
  // Location unchanged — old backups keep working with the new key. 404 when
  // BYO-S3 is not configured.
  rotateStorageCredentials(
    body: BackupsRotateStorageCredentialsRequest,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsStorageConfig>> {
    return this.client.request<BackupsStorageConfig>(`${BACKUPS_BASE}/storage/credentials`, {
      method: "PATCH",
      body,
      token: accessToken,
      auth: accessToken === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  // ── Storage: disable BYO-S3 (admin, idempotent) ────────────────────────────
  // Existing external backups keep resolving through pinned locations; only
  // new backups land in the managed pool.
  disableStorage(
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsDisableStorageResponse>> {
    return this.client.request<BackupsDisableStorageResponse>(`${BACKUPS_BASE}/storage`, {
      method: "DELETE",
      token: accessToken,
      auth: accessToken === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  // ── Storage: set/clear the self-imposed external cap (admin) ──────────────
  // Surface message when over_limit — being over is legal, non-destructive,
  // and must be visible in the summary, never a surprise 409 days later.
  // warning is present when no BYO-S3 storage is configured at all.
  setStorageLimit(
    body: BackupsSetStorageLimitRequest,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsSetStorageLimitResponse>> {
    return this.client.request<BackupsSetStorageLimitResponse>(`${BACKUPS_BASE}/storage/limit`, {
      method: "PATCH",
      body,
      token: accessToken,
      auth: accessToken === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  // ── Storage: usage split by pool (admin) ───────────────────────────────────
  // Two panels: managed (counts toward plan) vs own storage (own cost).
  // over_limit=true is the first visibility into refused new backups.
  getStorageSummary(
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsStorageSummaryResponse>> {
    return this.client.request<BackupsStorageSummaryResponse>(`${BACKUPS_BASE}/storage/summary`, {
      token: accessToken,
      auth: accessToken === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  // ── Health history (viewer, append-only, newest-first, ≤20 rows) ───────────
  // Gate the "Run restore drill" button on drill_supported (sql-only in v1;
  // show drill_reason when false). Never render a lite-derived green badge
  // without its caveat. unreachable_since badges a backup as unreachable
  // without scanning checks[] (set on unreachable/size_mismatch/
  // header_invalid, cleared on present_verified).
  getBackupHealth(
    connectionId: string,
    backupId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsHealthResponse>> {
    return this.client.request<BackupsHealthResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}/health`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  // ── Trigger full restore drill (editor, sql-only, async) ───────────────────
  // On 202, poll getBackupHealth every 5-10s for the new full_drill row
  // (30s–5min). On 429 surface the message directly (daily cap, concurrent
  // lock, or per-tier min interval).
  triggerRestoreDrill(
    connectionId: string,
    backupId: string,
    accessToken?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<BackupsTriggerDrillResponse>> {
    return this.client.request<BackupsTriggerDrillResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}/health/drill`,
      {
        method: "POST",
        token: accessToken,
        auth: accessToken === undefined,
        signal,
        expectedStatuses: [202],
      }
    );
  }

  // Structured RestoreSession codes ({code, message} detail) take precedence
  // over bare HTTP statuses — several codes share a status. The same applies
  // to the legacy restore's SCHEMA_RECONCILIATION_REQUIRED gate. The 409
  // admission payload (BackupsAdmissionPayload fields) is distinguished from
  // a plain in-progress conflict so the UI can prompt "switch to calyph" vs
  // render suggested_deletions + recovery_window_after.
  classifyFailure(failure: ApiFailure): BackupsFailureType {
    const raw = domainCode(failure);
    const code = raw?.toUpperCase();
    if (code && BACKUPS_SESSION_ERROR_CODES.has(code)) {
      return code.toLowerCase() as BackupsFailureType;
    }
    switch (failure.meta.status) {
      case 402:
        return "storage_limit";
      case 502:
        return "storage_delete_failed";
      case 503:
        return "service_unavailable";
      case 429:
        return "rate_limited";
      case 413:
        return "import_too_large";
      case 400:
        return "bad_request";
      case 404:
        return "not_found";
      case 403:
        return "tier_forbidden";
      case 422:
        return "validation";
      case 409:
        return isBackupsAdmissionPayload(failure.error.detail)
          ? "admission_refused"
          : "concurrent_backup";
      default:
        return "unknown";
    }
  }
}

// True when a 409 detail carries the structured Backup Admission Payload
// (physical gate and/or policy gate fields) rather than a plain string.
// Takes unknown because the payload arrives typed as the generic structured
// detail — the gate fields below are what identify it.
export function isBackupsAdmissionPayload(detail: unknown): detail is BackupsAdmissionPayload {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return false;
  const record = detail as Record<string, unknown>;
  return (
    "estimated_size_bytes" in record ||
    "max_object_size_bytes" in record ||
    "current_usage_bytes" in record ||
    "limit_bytes" in record ||
    "suggested_deletions" in record
  );
}

function queryString(params: object): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) query.set(key, String(value));
  }
  const serialized = query.toString();
  return serialized ? `?${serialized}` : "";
}

function domainCode(failure: ApiFailure): string | null {
  const detail = failure.error.detail;
  if (detail && typeof detail === "object" && !Array.isArray(detail) && "code" in detail) {
    return typeof detail.code === "string" ? detail.code : null;
  }
  return null;
}

// Exact UPPER_SNAKE values from the doc's Restore Session Error Codes table,
// plus the legacy restore's reconciliation gate (same {code, message} shape,
// documented on POST /{connection_id}/{backup_id}/restore).
const BACKUPS_SESSION_ERROR_CODES = new Set<string>([
  "RESTORE_PROPOSAL_STALE",
  "REWIND_ANCHOR_REQUIRED",
  "ENTITLEMENT_EXCEEDED",
  "IDEMPOTENCY_KEY_REUSED",
  "RESTORE_SESSION_TRANSITION_INVALID",
  "RESTORE_LOCK_CONTENTION",
  "CONFLICT_STRATEGY_REQUIRED",
  "TABLE_FILTER_NOT_ALLOWED",
  "TABLE_SELECTION_REQUIRED",
  "RECONCILIATION_INPUT_REQUIRED",
  "INVALID_CAST_TYPE",
  "PRE_REWIND_SNAPSHOT_REQUIRED",
  "REWIND_SIMULATION_UNAVAILABLE",
  "SCHEMA_RECONCILIATION_REQUIRED",
  "INTERNAL_ERROR",
]);
