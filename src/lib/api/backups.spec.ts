import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import {
  abortRestoreSession,
  acknowledgeRestoreSnapshot,
  createApiClient,
  createBackup,
  createRestoreSession,
  deleteBackup,
  deleteBackupSchedule,
  diffBackups,
  disableStorageConfig,
  downloadBackup,
  getBackup,
  getBackupHealth,
  getBackupSchedule,
  getRestoreJobStatus,
  getRestoreProposal,
  getRestoreProposalSql,
  getRestoreSession,
  getStorageConfig,
  getStorageSummary,
  importSignedBackup,
  listBackups,
  listCompletedBackups,
  listRestoreSessions,
  preflightRestoreSession,
  recreateRestoreTables,
  rotateStorageCredentials,
  saveBackupSchedule,
  setStorageConfig,
  setStorageLimit,
  simulateRestoreRewind,
  stageRestoreSnapshot,
  startRestoreSession,
  triggerBackupDrill,
} from "#lib/api/index.ts";
import {
  BACKUP_B_ID,
  BACKUP_ID,
  CONNECTION_ID,
  RESTORE_JOB_ID,
  RESTORE_SESSION_ID,
  backupCreatedResponse,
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
  restoreSessionListResponse,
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
import { handle, op } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

const client = createApiClient({ baseUrl: "http://api.test" });

describe("backup, restore, and storage API wrappers", () => {
  it("lists, filters completed, creates, gets, diffs, and deletes backups", async () => {
    server.use(
      handle(op.listBackupsApiV1BackupsConnectionIdGet, () => backupListResponse),
      handle(op.createBackupEndpointApiV1BackupsConnectionIdPost, async ({ request }) => {
        const body = (await request.json()) as { label: string };
        expect(body.label).toBe("manual-in-progress");
        return backupCreatedResponse;
      }),
      handle(op.getBackupApiV1BackupsConnectionIdBackupIdGet, () => backupDetailResponse),
      handle(op.diffBackupsEndpointApiV1BackupsConnectionIdDiffPost, () => backupDiffResponse),
      handle(op.deleteBackupApiV1BackupsConnectionIdBackupIdDelete, () => undefined)
    );

    const list = await listBackups(client, CONNECTION_ID, { limit: 50, offset: 0 });
    expect(list.total).toBe(2);

    const completed = await listCompletedBackups(client, CONNECTION_ID);
    expect(completed).toHaveLength(1);
    expect(completed[0]?.id).toBe(BACKUP_ID);

    const created = await createBackup(client, CONNECTION_ID, {
      label: "manual-in-progress",
      format: "sql",
    });
    expect(created.status).toBe("pending");

    const detail = await getBackup(client, CONNECTION_ID, BACKUP_ID);
    expect(detail.pg_version).toBe("PostgreSQL 16.4");

    const diff = await diffBackups(client, CONNECTION_ID, {
      backup_a_id: BACKUP_ID,
      backup_b_id: BACKUP_B_ID,
    });
    expect(diff.has_destructive_changes).toBe(true);

    await expect(deleteBackup(client, CONNECTION_ID, BACKUP_ID)).resolves.toBeUndefined();
  });

  it("leaves download Response body unread for both presigned JSON and gzip streams", async () => {
    server.use(
      http.get(
        `http://api.test/api/v1/backups/${CONNECTION_ID}/${BACKUP_ID}/download`,
        ({ request }) => {
          const part = new URL(request.url).searchParams.get("part");
          if (part === "1") {
            return new HttpResponse(new Uint8Array([1, 2, 3]), {
              status: 200,
              headers: { "content-type": "application/gzip" },
            });
          }
          return HttpResponse.json(backupDownloadLink);
        }
      )
    );

    const jsonRes = await downloadBackup(client, CONNECTION_ID, BACKUP_ID);
    expect(jsonRes.bodyUsed).toBe(false);
    expect(jsonRes.headers.get("content-type")).toContain("application/json");
    expect((await jsonRes.json()) as typeof backupDownloadLink).toEqual(backupDownloadLink);

    const binRes = await downloadBackup(client, CONNECTION_ID, BACKUP_ID, { part: 1 });
    expect(binRes.bodyUsed).toBe(false);
    expect(binRes.headers.get("content-type")).toContain("application/gzip");
    expect(new Uint8Array(await binRes.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("uploads signed .calyph import as multipart form data and reads health/drill/schedule", async () => {
    let seenConnectionId: FormDataEntryValue | null = null;
    let seenFile: FormDataEntryValue | null = null;
    server.use(
      handle(op.importSignedBackupApiV1BackupsImportPost, async ({ request }) => {
        const form = await request.formData();
        seenConnectionId = form.get("connection_id");
        seenFile = form.get("file");
        return backupImportedResponse;
      }),
      handle(
        op.getBackupHealthApiV1BackupsConnectionIdBackupIdHealthGet,
        () => backupHealthResponse
      ),
      handle(
        op.triggerFullRestoreDrillApiV1BackupsConnectionIdBackupIdHealthDrillPost,
        () => backupDrillQueued
      ),
      handle(op.getScheduleApiV1BackupsConnectionIdScheduleGet, () => scheduleResponse),
      handle(
        op.createOrUpdateScheduleApiV1BackupsConnectionIdSchedulePost,
        () => scheduleSavedResponse
      ),
      handle(op.deleteScheduleApiV1BackupsConnectionIdScheduleDelete, () => undefined)
    );

    const imported = await importSignedBackup(
      client,
      CONNECTION_ID,
      new Blob(["calyph-bytes"], { type: "application/octet-stream" })
    );
    expect(imported.backup_id).toBe(BACKUP_ID);
    expect(seenConnectionId).toBe(CONNECTION_ID);
    expect(seenFile).toBeInstanceOf(Blob);

    const health = await getBackupHealth(client, CONNECTION_ID, BACKUP_ID);
    expect(health.drill_supported).toBe(true);

    const drill = await triggerBackupDrill(client, CONNECTION_ID, BACKUP_ID);
    expect(drill.status).toBe("queued");

    const schedule = await getBackupSchedule(client, CONNECTION_ID);
    expect(schedule.cron).toBe("0 2 * * *");

    const saved = await saveBackupSchedule(client, CONNECTION_ID, { cron: "0 2 * * *" });
    expect(saved.enabled).toBe(true);

    await expect(deleteBackupSchedule(client, CONNECTION_ID)).resolves.toBeUndefined();
  });

  it("handles restore proposal (JSON and SQL), sessions lifecycle, recreate-tables, and job status", async () => {
    server.use(
      http.post(
        `http://api.test/api/v1/backups/${CONNECTION_ID}/${BACKUP_ID}/restore-proposal`,
        ({ request }) => {
          const format = new URL(request.url).searchParams.get("format");
          if (format === "sql") {
            return new HttpResponse("ALTER TABLE public.orders ADD COLUMN note text;", {
              status: 200,
              headers: { "content-type": "text/plain" },
            });
          }
          return HttpResponse.json(restoreProposalResponse);
        }
      ),
      handle(
        op.listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet,
        () => restoreSessionListResponse
      ),
      handle(
        op.createRestoreSessionEndpointApiV1BackupsConnectionIdBackupIdRestoreSessionsPost,
        () => restoreSessionResponse
      ),
      handle(
        op.getRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdGet,
        () => restoreSessionResponse
      ),
      handle(
        op.preflightRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdPreflightPost,
        () => restoreJobQueuedResponse
      ),
      handle(
        op.stagePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotPost,
        () => ({ ...restoreSessionResponse, state: "snapshot_staged" as const })
      ),
      handle(
        op.acknowledgePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotAckPost,
        () => ({ ...restoreSessionResponse, state: "snapshot_downloaded" as const })
      ),
      handle(
        op.simulateRewindEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSimulateRewindPost,
        () => rewindSimulationResponse
      ),
      handle(
        op.startRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdStartPost,
        () => restoreJobQueuedResponse
      ),
      handle(
        op.abortRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdAbortPost,
        () => ({ ...restoreSessionResponse, state: "aborted" as const })
      ),
      handle(
        op.recreateTablesFromBackupEndpointApiV1BackupsConnectionIdBackupIdRecreateTablesPost,
        () => recreateTablesResponse
      ),
      handle(op.getRestoreJobStatusApiV1BackupsRestoreJobIdStatusGet, () => restoreJobResponse)
    );

    const proposal = await getRestoreProposal(client, CONNECTION_ID, BACKUP_ID);
    expect(proposal.schema_delta.fingerprint_sha256).toHaveLength(64);

    const sql = await getRestoreProposalSql(client, CONNECTION_ID, BACKUP_ID);
    expect(sql).toContain("ALTER TABLE public.orders");

    const sessions = await listRestoreSessions(client, CONNECTION_ID, { open: true });
    expect(sessions.sessions).toHaveLength(1);

    const created = await createRestoreSession(client, CONNECTION_ID, BACKUP_ID, {
      strategy: "handpick",
      proposal_fingerprint: proposal.schema_delta.fingerprint_sha256,
      idempotency_key: "key-1",
    });
    expect(created.id).toBe(RESTORE_SESSION_ID);

    const loaded = await getRestoreSession(client, RESTORE_SESSION_ID);
    expect(loaded.state).toBe("proposed");

    const preflighted = await preflightRestoreSession(client, RESTORE_SESSION_ID);
    expect(preflighted.job_id).toBe(RESTORE_JOB_ID);

    const staged = await stageRestoreSnapshot(client, RESTORE_SESSION_ID);
    expect(staged.state).toBe("snapshot_staged");

    const acked = await acknowledgeRestoreSnapshot(client, RESTORE_SESSION_ID, {
      sha256: "a".repeat(64),
      size_bytes: 1024,
      downloaded_at: "2026-12-30T12:10:00+00:00",
    });
    expect(acked.state).toBe("snapshot_downloaded");

    const sim = await simulateRestoreRewind(client, RESTORE_SESSION_ID);
    expect(sim.rewind_hops).toBe(1);

    const started = await startRestoreSession(client, RESTORE_SESSION_ID, {
      conflict_strategy: "skip",
      selected_tables: ["public.orders"],
    });
    expect(started.job_id).toBe(RESTORE_JOB_ID);

    const aborted = await abortRestoreSession(client, RESTORE_SESSION_ID);
    expect(aborted.state).toBe("aborted");

    const recreated = await recreateRestoreTables(client, CONNECTION_ID, BACKUP_ID, {
      tables: ["public.orders"],
      dry_run: true,
    });
    expect(recreated.recreated).toEqual(["public.orders"]);

    const job = await getRestoreJobStatus(client, RESTORE_JOB_ID);
    expect(job.status).toBe("COMPLETED");
  });

  it("reads and updates workspace BYO-S3 storage config, credentials, limit, and summary", async () => {
    server.use(
      handle(op.getStorageConfigApiV1BackupsStorageGet, () => storageConfigState),
      handle(op.setStorageConfigApiV1BackupsStoragePut, () => storageConfigResponse),
      handle(op.disableStorageConfigApiV1BackupsStorageDelete, () => storageDisabledResponse),
      handle(
        op.rotateStorageCredentialsApiV1BackupsStorageCredentialsPatch,
        () => storageConfigResponse
      ),
      handle(op.setStorageLimitApiV1BackupsStorageLimitPatch, () => storageLimitResponse),
      handle(op.getStorageSummaryApiV1BackupsStorageSummaryGet, () => storageSummaryResponse)
    );

    const cfg = await getStorageConfig(client);
    expect(cfg.enabled).toBe(true);

    const setRes = await setStorageConfig(client, {
      provider: "r2",
      bucket: "calyphant-backups",
      account_id: "acct-1",
      access_key_id: "AKIA",
      secret_access_key: "secret",
    });
    expect(setRes.provider).toBe("r2");

    const rotated = await rotateStorageCredentials(client, {
      access_key_id: "AKIA2",
      secret_access_key: "secret2",
    });
    expect(rotated.access_key_configured).toBe(true);

    const limitRes = await setStorageLimit(client, { storage_limit_bytes: 5_368_709_120 });
    expect(limitRes.over_limit).toBe(false);

    const summary = await getStorageSummary(client);
    expect(summary.calyphant.backup_count).toBe(1);

    const disabled = await disableStorageConfig(client);
    expect(disabled.enabled).toBe(false);
  });

  it("requires path parameters on every connection/backup/session wrapper", () => {
    const check = () => {
      // @ts-expect-error connectionId is required
      void listBackups(client);
      // @ts-expect-error backupId is required
      void getBackup(client, CONNECTION_ID);
      // @ts-expect-error restoreSessionId is required
      void getRestoreSession(client);
    };
    expect(typeof check).toBe("function");
  });
});
