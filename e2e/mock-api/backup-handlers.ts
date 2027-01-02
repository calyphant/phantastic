import { http, HttpResponse, type HttpHandler } from "msw";
import type {
  BackupDetailResponse,
  BackupListItem,
  CreateBackupRequest,
  CreateRestoreSessionRequest,
  CreateScheduleRequest,
  RestoreExecutionRequest,
  RestoreJobResponse,
  RestoreProposalResponse,
  RestoreSessionResponse,
  RotateCredentialsRequest,
  ScheduleResponse,
  SnapshotAcknowledgementRequest,
  StorageConfigRequest,
  StorageConfigState,
  StorageLimitRequest,
  WorkspaceRole,
} from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { preRestoreSnapshotLabel } from "#lib/domain/backups/backup.ts";
import {
  BACKUP_ID,
  RESTORE_JOB_ID,
  RESTORE_SESSION_ID,
  STORAGE_ID,
  backupDetailResponse,
  backupDiffResponse,
  backupDownloadLink,
  backupDrillQueued,
  backupHealthResponse,
  backupImportedResponse,
  backupListResponse,
  recreateTablesResponse,
  restoreJobQueuedResponse,
  restoreJobResponse,
  restoreProposalResponse,
  restoreSessionResponse,
  rewindSimulationResponse,
  scheduleResponse,
  scheduleSavedResponse,
  storageConfigResponse,
  storageConfigState,
  storageDisabledResponse,
  storageLimitResponse,
  storageSummaryResponse,
} from "#lib/testing/api/fixtures/backups.ts";
import { backupList as migrationBackupList } from "#lib/testing/api/fixtures/migrations.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { emit } from "./socket-hub.ts";
import { state } from "./state.ts";

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

const coded = (status: number, code: string, message = code, detail: unknown = { code, message }) =>
  HttpResponse.json({ code, error: message, detail, request_id: "mock" } as never, { status });

interface BackupMockFlags {
  admissionError: boolean;
  deleteFail502: boolean;
  leaseUnavailable: boolean;
  proposalStale: boolean;
  missingLiveTable: boolean;
  proxyDownloadStream: boolean;
}

const DEFAULT_FLAGS: BackupMockFlags = {
  admissionError: false,
  deleteFail502: false,
  leaseUnavailable: false,
  proposalStale: false,
  missingLiveTable: false,
  proxyDownloadStream: false,
};

let backups: BackupListItem[] = [];
let schedule: ScheduleResponse | null = null;
let storage: StorageConfigState = structuredClone(storageConfigState);
let sessions = new Map<string, RestoreSessionResponse>();
let jobs = new Map<string, RestoreJobResponse>();
let flags: BackupMockFlags = { ...DEFAULT_FLAGS };
let seq = 1;

export function resetBackupsMock(): void {
  backups = [
    ...structuredClone(migrationBackupList.backups),
    ...structuredClone(backupListResponse.backups.filter((item) => item.status === "completed")),
  ];
  schedule = structuredClone(scheduleResponse);
  storage = structuredClone(storageConfigState);
  sessions = new Map([[restoreSessionResponse.id, structuredClone(restoreSessionResponse)]]);
  jobs = new Map([[restoreJobResponse.job_id, structuredClone(restoreJobResponse)]]);
  flags = { ...DEFAULT_FLAGS };
  seq = 1;
}

resetBackupsMock();

export function backupHandlers({ claimsOf, unauthorized }: Helpers): HttpHandler[] {
  function requireRole(
    info: ResolverInfo,
    minRole: WorkspaceRole
  ): { workspaceId: string } | Response {
    const claims = claimsOf(info.request);
    if (!claims?.sub || !claims.workspace_id) return unauthorized();
    const ws = state.workspaces.get(claims.workspace_id);
    if (!ws || ROLE_RANK[ws.role] < ROLE_RANK[minRole]) {
      return coded(403, "INSUFFICIENT_ROLE", `${minRole} role required`);
    }
    return { workspaceId: claims.workspace_id };
  }

  function requireConnection(info: ResolverInfo, minRole: WorkspaceRole) {
    const auth = requireRole(info, minRole);
    if (auth instanceof Response) return auth;
    const connectionId = String(info.params.connection_id ?? "");
    const conn = state.connections.find(
      (c) => c.id === connectionId && c.workspace_id === auth.workspaceId
    );
    if (!conn) return coded(404, "CONNECTION_NOT_FOUND", "Connection not found.");
    return { ...auth, connectionId };
  }

  return [
    http.get("*/__mock/backups", () =>
      HttpResponse.json({
        backups,
        schedule,
        storage,
        sessions: [...sessions.values()],
        flags,
      })
    ),

    http.post("*/__mock/backups", async ({ request }) => {
      const patch = (await request.json()) as Partial<BackupMockFlags> & {
        storageEnabled?: boolean;
      };
      flags = { ...flags, ...patch };
      if (patch.storageEnabled === false) {
        storage = { enabled: false, storage_limit_bytes: null, current_storage: null };
      } else if (patch.storageEnabled === true) {
        storage = structuredClone(storageConfigState);
      }
      return new HttpResponse(null, { status: 204 });
    }),

    // Literal BYO-S3 storage and import paths must come before :connection_id / :backup_id routes.
    handle(op.getStorageSummaryApiV1BackupsStorageSummaryGet, (info) => {
      const auth = requireRole(info, "admin");
      if (auth instanceof Response) return auth as never;
      return structuredClone(storageSummaryResponse) as never;
    }),

    handle(op.getStorageConfigApiV1BackupsStorageGet, (info) => {
      const auth = requireRole(info, "admin");
      if (auth instanceof Response) return auth as never;
      return structuredClone(storage) as never;
    }),

    handle(op.setStorageConfigApiV1BackupsStoragePut, async (info) => {
      const auth = requireRole(info, "admin");
      if (auth instanceof Response) return auth as never;
      const body = (await info.request.json()) as StorageConfigRequest;
      const updated = {
        ...structuredClone(storageConfigResponse),
        id: STORAGE_ID,
        provider: body.provider,
        bucket: body.bucket,
        region: body.region ?? null,
        endpoint: body.endpoint ?? storageConfigResponse.endpoint,
        force_path_style: body.force_path_style ?? false,
        verify_ssl: body.verify_ssl ?? true,
        capabilities: storageConfigResponse.capabilities
          ? {
              ...structuredClone(storageConfigResponse.capabilities),
              presigned_downloads_supported: body.verify_ssl ?? true,
              download_must_proxy_through_backend: !(body.verify_ssl ?? true),
            }
          : null,
      };
      storage = {
        enabled: true,
        storage_limit_bytes: storage.storage_limit_bytes,
        current_storage: updated,
      };
      return structuredClone(updated) as never;
    }),

    handle(op.disableStorageConfigApiV1BackupsStorageDelete, (info) => {
      const auth = requireRole(info, "admin");
      if (auth instanceof Response) return auth as never;
      storage = { enabled: false, storage_limit_bytes: null, current_storage: null };
      return structuredClone(storageDisabledResponse) as never;
    }),

    handle(op.rotateStorageCredentialsApiV1BackupsStorageCredentialsPatch, async (info) => {
      const auth = requireRole(info, "admin");
      if (auth instanceof Response) return auth as never;
      const _body = (await info.request.json()) as RotateCredentialsRequest;
      if (!storage.current_storage) {
        return coded(404, "STORAGE_NOT_CONFIGURED", "No external storage configured.") as never;
      }
      return structuredClone(storage.current_storage) as never;
    }),

    handle(op.setStorageLimitApiV1BackupsStorageLimitPatch, async (info) => {
      const auth = requireRole(info, "admin");
      if (auth instanceof Response) return auth as never;
      const body = (await info.request.json()) as StorageLimitRequest;
      storage = { ...storage, storage_limit_bytes: body.storage_limit_bytes };
      return {
        ...storageLimitResponse,
        storage_limit_bytes: body.storage_limit_bytes,
      } as never;
    }),

    handle(op.importSignedBackupApiV1BackupsImportPost, async (info) => {
      const auth = requireRole(info, "admin");
      if (auth instanceof Response) return auth as never;
      const form = await info.request.formData();
      const connectionId = String(form.get("connection_id") ?? "");
      const file = form.get("file");
      const filename = file instanceof File ? file.name : "imported.calyph";
      const id = `00000000-0000-4000-8000-${String(1000 + seq++).padStart(12, "0")}`;
      backups.unshift({
        id,
        label: filename.replace(/\.(calyph|gz)+$/g, "") || "imported",
        format: "calyph",
        status: "completed",
        size_bytes: file instanceof File ? file.size : 1024,
        part_count: 1,
        total_rows: 100,
        schema_version: "20261231001",
        schema_order_index: 6,
        head_migration_id: null,
        series_id: null,
        schema_fingerprint: "c".repeat(64),
        sealed_at: new Date().toISOString(),
        error: null,
        created_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
        privilege_warnings: [],
        unreachable_since: null,
      });
      return { ...backupImportedResponse, backup_id: id, connection_id: connectionId } as never;
    }),

    handle(op.getRestoreJobStatusApiV1BackupsRestoreJobIdStatusGet, (info) => {
      const auth = requireRole(info, "viewer");
      if (auth instanceof Response) return auth as never;
      const jobId = String(info.params.restore_job_id ?? RESTORE_JOB_ID);
      const job = jobs.get(jobId) ?? restoreJobResponse;
      return structuredClone(job) as never;
    }),

    handle(
      op.preflightRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdPreflightPost,
      (info) => {
        const auth = requireRole(info, "editor");
        if (auth instanceof Response) return auth as never;
        const sessionId = String(info.params.restore_session_id ?? RESTORE_SESSION_ID);
        const session = sessions.get(sessionId);
        if (!session) return coded(404, "RESTORE_SESSION_NOT_FOUND") as never;
        session.state = "preflighted";
        const jobId = `job-pre-${seq++}`;
        jobs.set(jobId, {
          ...structuredClone(restoreJobResponse),
          job_id: jobId,
          status: "COMPLETED",
          result: {
            kind: "preflight",
            phase: 1,
            restore_session_id: sessionId,
            has_conflicts: false,
            conflict_report: {},
            message: "Preflight passed with no row conflicts.",
          },
        });
        return { ...restoreJobQueuedResponse, job_id: jobId } as never;
      }
    ),

    handle(
      op.acknowledgePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotAckPost,
      async (info) => {
        const auth = requireRole(info, "editor");
        if (auth instanceof Response) return auth as never;
        const sessionId = String(info.params.restore_session_id ?? RESTORE_SESSION_ID);
        const session = sessions.get(sessionId);
        if (!session) return coded(404, "RESTORE_SESSION_NOT_FOUND") as never;
        const body = (await info.request.json()) as SnapshotAcknowledgementRequest;
        if (!/^[0-9a-f]{64}$/i.test(body.sha256)) {
          return coded(422, "SNAPSHOT_ACK_INVALID", "Invalid SHA-256 checksum.") as never;
        }
        session.state = "snapshot_downloaded";
        return structuredClone(session) as never;
      }
    ),

    handle(
      op.stagePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotPost,
      (info) => {
        const auth = requireRole(info, "editor");
        if (auth instanceof Response) return auth as never;
        const sessionId = String(info.params.restore_session_id ?? RESTORE_SESSION_ID);
        const session = sessions.get(sessionId);
        if (!session) return coded(404, "RESTORE_SESSION_NOT_FOUND") as never;
        const snapLabel = preRestoreSnapshotLabel(sessionId);
        if (!backups.some((b) => b.label === snapLabel)) {
          backups.unshift({
            id: `snap-${sessionId.slice(0, 8)}-${seq++}`,
            label: snapLabel,
            format: "sql",
            status: "completed",
            size_bytes: 2048,
            part_count: 1,
            total_rows: 10,
            schema_version: "20261231001",
            schema_order_index: 5,
            head_migration_id: null,
            series_id: null,
            schema_fingerprint: "s".repeat(64),
            sealed_at: new Date().toISOString(),
            error: null,
            created_at: new Date().toISOString(),
            completed_at: new Date().toISOString(),
            privilege_warnings: [],
            unreachable_since: null,
          });
        }
        session.state = "snapshot_staged";
        return structuredClone(session) as never;
      }
    ),

    handle(
      op.simulateRewindEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSimulateRewindPost,
      (info) => {
        const auth = requireRole(info, "admin");
        if (auth instanceof Response) return auth as never;
        return structuredClone(rewindSimulationResponse) as never;
      }
    ),

    handle(
      op.startRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdStartPost,
      async (info) => {
        const auth = requireRole(info, "editor");
        if (auth instanceof Response) return auth as never;
        const sessionId = String(info.params.restore_session_id ?? RESTORE_SESSION_ID);
        const session = sessions.get(sessionId);
        if (!session) return coded(404, "RESTORE_SESSION_NOT_FOUND") as never;
        if (flags.proposalStale) {
          return coded(409, "RESTORE_PROPOSAL_STALE", "Schema moved since proposal.") as never;
        }
        if (session.strategy === "rewind_then_restore" && session.state !== "snapshot_downloaded") {
          return coded(
            409,
            "SNAPSHOT_ACK_MISMATCH",
            "Pre-restore snapshot must be downloaded and acknowledged before starting a rewind restore."
          ) as never;
        }
        if (flags.leaseUnavailable) {
          return coded(503, "RESTORE_LEASE_UNAVAILABLE", "Restore lease is held.") as never;
        }
        if (flags.missingLiveTable) {
          return coded(
            409,
            "RESTORE_TABLE_MISSING_LIVE",
            "Target table is missing on the live database."
          ) as never;
        }
        const _body = (await info.request.json()) as RestoreExecutionRequest;
        session.state = "committed";
        session.completed_at = new Date().toISOString();
        const jobId = `job-run-${seq++}`;
        jobs.set(jobId, {
          job_id: jobId,
          status: "COMPLETED",
          error: null,
          result: {
            kind: "restored",
            phase: 2,
            audit_warning: false,
            restore_migration_id: null,
            restored_tables: ["public.orders"],
            rewind_hops: null,
            rewind_series_id: null,
            schema_order_index: 5,
            schema_version: "20261231001",
            skipped_rows: {},
            strategy: _body.conflict_strategy ?? "skip",
          },
        });
        emit(auth.workspaceId, {
          event: "restore_session_progress",
          workspace_id: auth.workspaceId,
          connection_id: session.connection_id,
          restore_session_id: sessionId,
          state: "committed",
          emitted_at: new Date().toISOString(),
        } as never);
        return { job_id: jobId } as never;
      }
    ),

    handle(
      op.abortRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdAbortPost,
      (info) => {
        const auth = requireRole(info, "editor");
        if (auth instanceof Response) return auth as never;
        const sessionId = String(info.params.restore_session_id ?? RESTORE_SESSION_ID);
        const session = sessions.get(sessionId);
        if (!session) return coded(404, "RESTORE_SESSION_NOT_FOUND") as never;
        session.state = "aborted";
        return structuredClone(session) as never;
      }
    ),

    handle(op.getRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdGet, (info) => {
      const auth = requireRole(info, "viewer");
      if (auth instanceof Response) return auth as never;
      const sessionId = String(info.params.restore_session_id ?? RESTORE_SESSION_ID);
      const session = sessions.get(sessionId);
      if (!session) return coded(404, "RESTORE_SESSION_NOT_FOUND") as never;
      return structuredClone(session) as never;
    }),

    handle(op.listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      return {
        sessions: [...sessions.values()].filter((s) => s.connection_id === ctx.connectionId),
      } as never;
    }),

    handle(op.getScheduleApiV1BackupsConnectionIdScheduleGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      if (!schedule) return coded(404, "SCHEDULE_NOT_FOUND", "No schedule configured.") as never;
      return structuredClone(schedule) as never;
    }),

    handle(op.createOrUpdateScheduleApiV1BackupsConnectionIdSchedulePost, async (info) => {
      const ctx = requireConnection(info, "admin");
      if (ctx instanceof Response) return ctx as never;
      const body = (await info.request.json()) as CreateScheduleRequest;
      schedule = {
        id: schedule?.id ?? scheduleResponse.id,
        cron: body.cron,
        enabled: true,
        format: body.format ?? "calyph",
        label_template: body.label_template ?? "scheduled-{date}",
        schema_only: body.schema_only ?? false,
        last_backup_id: schedule?.last_backup_id ?? BACKUP_ID,
        last_run: schedule?.last_run ?? null,
        next_run: "2026-12-31T02:00:00+00:00",
      };
      return HttpResponse.json(
        {
          ...scheduleSavedResponse,
          connection_id: ctx.connectionId,
          cron: schedule.cron,
          next_run: schedule.next_run,
        } as never,
        { status: 201 }
      );
    }),

    handle(op.deleteScheduleApiV1BackupsConnectionIdScheduleDelete, (info) => {
      const ctx = requireConnection(info, "admin");
      if (ctx instanceof Response) return ctx as never;
      schedule = null;
      return new HttpResponse(null, { status: 204 }) as never;
    }),

    handle(op.diffBackupsEndpointApiV1BackupsConnectionIdDiffPost, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      return structuredClone(backupDiffResponse) as never;
    }),

    handle(op.downloadBackupApiV1BackupsConnectionIdBackupIdDownloadGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const partParam = new URL(info.request.url).searchParams.get("part");
      if (partParam !== null) {
        const part = Number(partParam);
        if (!Number.isInteger(part) || part < 1) {
          return coded(422, "VALIDATION_ERROR", "part must be an integer >= 1.") as never;
        }
      }
      const backupId = String(info.params.backup_id ?? "");
      const item = backups.find((b) => b.id === backupId);
      if (!item) return coded(404, "BACKUP_NOT_FOUND", "Backup not found.") as never;
      if (flags.proxyDownloadStream || item.label.startsWith("pre-restore-")) {
        return new Response(new TextEncoder().encode(`-- backup ${backupId}`), {
          status: 200,
          headers: {
            "content-type": "application/gzip",
            "content-disposition": `attachment; filename="${backupId}_0.gz"`,
          },
        }) as never;
      }
      return structuredClone(backupDownloadLink) as never;
    }),

    handle(op.getBackupHealthApiV1BackupsConnectionIdBackupIdHealthGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      return structuredClone(backupHealthResponse) as never;
    }),

    handle(op.triggerFullRestoreDrillApiV1BackupsConnectionIdBackupIdHealthDrillPost, (info) => {
      const ctx = requireConnection(info, "editor");
      if (ctx instanceof Response) return ctx as never;
      const backupId = String(info.params.backup_id ?? "");
      return { ...backupDrillQueued, backup_id: backupId } as never;
    }),

    handle(
      op.restoreProposalEndpointApiV1BackupsConnectionIdBackupIdRestoreProposalPost,
      (info) => {
        const ctx = requireConnection(info, "editor");
        if (ctx instanceof Response) return ctx as never;
        const url = new URL(info.request.url);
        if (url.searchParams.get("format") === "sql") {
          return new Response("BEGIN;\n-- reconcile public.orders\nCOMMIT;\n", {
            status: 200,
            headers: { "content-type": "text/plain" },
          }) as never;
        }
        return structuredClone(restoreProposalResponse) as RestoreProposalResponse as never;
      }
    ),

    handle(
      op.createRestoreSessionEndpointApiV1BackupsConnectionIdBackupIdRestoreSessionsPost,
      async (info) => {
        const ctx = requireConnection(info, "editor");
        if (ctx instanceof Response) return ctx as never;
        if (flags.proposalStale) {
          return coded(409, "RESTORE_PROPOSAL_STALE", "Schema moved since proposal.") as never;
        }
        const body = (await info.request.json()) as CreateRestoreSessionRequest;
        const id = `00000000-0000-4000-8000-${String(2000 + seq++).padStart(12, "0")}`;
        const created: RestoreSessionResponse = {
          ...structuredClone(restoreSessionResponse),
          id,
          connection_id: ctx.connectionId,
          source_backup_id: String(info.params.backup_id ?? BACKUP_ID),
          strategy: body.strategy,
          state: "proposed",
          proposal_fingerprint: body.proposal_fingerprint,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          completed_at: null,
        };
        sessions.set(id, created);
        return HttpResponse.json(created as never, { status: 201 });
      }
    ),

    handle(
      op.recreateTablesFromBackupEndpointApiV1BackupsConnectionIdBackupIdRecreateTablesPost,
      (info) => {
        const ctx = requireConnection(info, "editor");
        if (ctx instanceof Response) return ctx as never;
        return structuredClone(recreateTablesResponse) as never;
      }
    ),

    handle(op.getBackupApiV1BackupsConnectionIdBackupIdGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      const backupId = String(info.params.backup_id ?? "");
      const found = backups.find((b) => b.id === backupId);
      if (!found) return coded(404, "BACKUP_NOT_FOUND", "Backup not found.") as never;
      const detail: BackupDetailResponse = {
        ...backupDetailResponse,
        ...found,
        connection_id: ctx.connectionId,
      };
      return detail as never;
    }),

    handle(op.deleteBackupApiV1BackupsConnectionIdBackupIdDelete, (info) => {
      const ctx = requireConnection(info, "admin");
      if (ctx instanceof Response) return ctx as never;
      const backupId = String(info.params.backup_id ?? "");
      if (flags.deleteFail502) {
        return coded(502, "STORAGE_DELETE_FAILED", "Failed to delete 1 of 2 storage objects.", {
          code: "STORAGE_DELETE_FAILED",
          failed_parts: 1,
          total_parts: 2,
        }) as never;
      }
      const before = backups.length;
      backups = backups.filter((b) => b.id !== backupId);
      if (backups.length === before) return coded(404, "BACKUP_NOT_FOUND") as never;
      return new HttpResponse(null, { status: 204 }) as never;
    }),

    handle(op.listBackupsApiV1BackupsConnectionIdGet, (info) => {
      const ctx = requireConnection(info, "viewer");
      if (ctx instanceof Response) return ctx as never;
      return {
        backups: structuredClone(backups),
        total: backups.length,
        limit: 50,
        offset: 0,
      } as never;
    }),

    handle(op.createBackupEndpointApiV1BackupsConnectionIdPost, async (info) => {
      const ctx = requireConnection(info, "editor");
      if (ctx instanceof Response) return ctx as never;
      if (flags.admissionError) {
        return coded(409, "EXTERNAL_STORAGE_LIMIT_EXCEEDED", "Storage cap reached.", {
          code: "EXTERNAL_STORAGE_LIMIT_EXCEEDED",
          suggested_deletions: backups.slice(0, 2).map((b) => ({
            backup_id: b.id,
            label: b.label,
            size_bytes: b.size_bytes ?? null,
            created_at: b.created_at,
          })),
        }) as never;
      }
      const body = (await info.request.json()) as CreateBackupRequest;
      const id = `00000000-0000-4000-8000-${String(3000 + seq++).padStart(12, "0")}`;
      const item: BackupListItem = {
        id,
        label: body.label,
        format: body.format ?? "calyph",
        status: "completed",
        size_bytes: 1_048_576,
        part_count: 1,
        total_rows: 500,
        schema_version: "20261231002",
        schema_order_index: 6,
        head_migration_id: null,
        series_id: null,
        schema_fingerprint: "d".repeat(64),
        sealed_at: new Date().toISOString(),
        error: null,
        created_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
        privilege_warnings: [],
        unreachable_since: null,
      };
      backups.unshift(item);
      emit(ctx.workspaceId, {
        event: "backup_progress",
        workspace_id: ctx.workspaceId,
        connection_id: ctx.connectionId,
        backup_id: id,
        status: "completed",
        emitted_at: new Date().toISOString(),
      } as never);
      return HttpResponse.json(
        {
          id,
          status: item.status,
          size_bytes: item.size_bytes,
          part_count: item.part_count,
          schema_version: item.schema_version,
          schema_order_index: item.schema_order_index,
          head_migration_id: null,
          series_id: null,
        } as never,
        { status: 202 }
      );
    }),
  ];
}
