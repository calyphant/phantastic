import type { Client } from "./client";
import { toApiError } from "./errors";
import {
  abortRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdAbortPost,
  acknowledgePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotAckPost,
  createBackupEndpointApiV1BackupsConnectionIdPost,
  createOrUpdateScheduleApiV1BackupsConnectionIdSchedulePost,
  createRestoreSessionEndpointApiV1BackupsConnectionIdBackupIdRestoreSessionsPost,
  deleteBackupApiV1BackupsConnectionIdBackupIdDelete,
  deleteScheduleApiV1BackupsConnectionIdScheduleDelete,
  diffBackupsEndpointApiV1BackupsConnectionIdDiffPost,
  disableStorageConfigApiV1BackupsStorageDelete,
  downloadBackupApiV1BackupsConnectionIdBackupIdDownloadGet,
  getBackupApiV1BackupsConnectionIdBackupIdGet,
  getBackupHealthApiV1BackupsConnectionIdBackupIdHealthGet,
  getRestoreJobStatusApiV1BackupsRestoreJobIdStatusGet,
  getRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdGet,
  getScheduleApiV1BackupsConnectionIdScheduleGet,
  getStorageConfigApiV1BackupsStorageGet,
  getStorageSummaryApiV1BackupsStorageSummaryGet,
  importSignedBackupApiV1BackupsImportPost,
  listBackupsApiV1BackupsConnectionIdGet,
  listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet,
  preflightRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdPreflightPost,
  recreateTablesFromBackupEndpointApiV1BackupsConnectionIdBackupIdRecreateTablesPost,
  restoreProposalEndpointApiV1BackupsConnectionIdBackupIdRestoreProposalPost,
  rotateStorageCredentialsApiV1BackupsStorageCredentialsPatch,
  setStorageConfigApiV1BackupsStoragePut,
  setStorageLimitApiV1BackupsStorageLimitPatch,
  simulateRewindEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSimulateRewindPost,
  stagePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotPost,
  startRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdStartPost,
  triggerFullRestoreDrillApiV1BackupsConnectionIdBackupIdHealthDrillPost,
} from "./generated/sdk.gen";
import type {
  BackupCreatedResponse,
  BackupDetailResponse,
  BackupDiffMeta,
  BackupDiffResponse,
  BackupDownloadLink,
  BackupDrillQueued,
  BackupErrorDetail,
  BackupErrorResponse,
  BackupHealthResponse,
  BackupImportedResponse,
  BackupListItem,
  BackupListResponse,
  BackupProgressEvent,
  BackupStatus,
  CreateBackupRequest,
  CreateRestoreSessionRequest,
  CreateScheduleRequest,
  DiffBackupsRequest,
  DrillProgressEvent,
  RecreateTablesRequest,
  RecreateTablesResponse,
  RestoreAppliedResult,
  RestoreChoices,
  RestoreConflictTable,
  RestoreExecutionRequest,
  RestoreJobQueuedResponse,
  RestoreJobResponse,
  RestorePreflightResult,
  RestoreProposalAction,
  RestoreProposalResponse,
  RestoreReconcileSeverity,
  RestoreReconciliation,
  RestoreSchemaDelta,
  RestoreSchemaDeltaOperation,
  RestoreSessionListResponse,
  RestoreSessionProgressEvent,
  RestoreSessionResponse,
  RestoreSessionState,
  RewindSimulationResponse,
  RotateCredentialsRequest,
  ScheduleResponse,
  ScheduleSavedResponse,
  SnapshotAcknowledgementRequest,
  StorageCapabilities,
  StorageConfigRequest,
  StorageConfigResponse,
  StorageConfigState,
  StorageDisabledResponse,
  StorageLimitRequest,
  StorageLimitResponse,
  StoragePoolUsage,
  StorageSummaryResponse,
} from "./generated/types.gen";

export type {
  BackupCreatedResponse,
  BackupDetailResponse,
  BackupDiffMeta,
  BackupDiffResponse,
  BackupDownloadLink,
  BackupDrillQueued,
  BackupErrorDetail,
  BackupErrorResponse,
  BackupHealthResponse,
  BackupImportedResponse,
  BackupListItem,
  BackupListResponse,
  BackupProgressEvent,
  BackupStatus,
  CreateBackupRequest,
  CreateRestoreSessionRequest,
  CreateScheduleRequest,
  DiffBackupsRequest,
  DrillProgressEvent,
  RecreateTablesRequest,
  RecreateTablesResponse,
  RestoreAppliedResult,
  RestoreChoices,
  RestoreConflictTable,
  RestoreExecutionRequest,
  RestoreJobQueuedResponse,
  RestoreJobResponse,
  RestorePreflightResult,
  RestoreProposalAction,
  RestoreProposalResponse,
  RestoreReconcileSeverity,
  RestoreReconciliation,
  RestoreSchemaDelta,
  RestoreSchemaDeltaOperation,
  RestoreSessionListResponse,
  RestoreSessionProgressEvent,
  RestoreSessionResponse,
  RestoreSessionState,
  RewindSimulationResponse,
  RotateCredentialsRequest,
  ScheduleResponse,
  ScheduleSavedResponse,
  SnapshotAcknowledgementRequest,
  StorageCapabilities,
  StorageConfigRequest,
  StorageConfigResponse,
  StorageConfigState,
  StorageDisabledResponse,
  StorageLimitRequest,
  StorageLimitResponse,
  StoragePoolUsage,
  StorageSummaryResponse,
};

// Backups, health/drills, schedules, restore sessions and BYO-S3 storage (backups.md).
// Legacy `POST /backups/{connection_id}/{backup_id}/restore` is intentionally omitted:
// Phase 8 D6 uses restore sessions exclusively.

export async function listBackups(
  client: Client,
  connectionId: string,
  query?: { limit?: number; offset?: number },
  signal?: AbortSignal
): Promise<BackupListResponse> {
  const { data } = await listBackupsApiV1BackupsConnectionIdGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

/**
 * Completed backups of one connection, newest first as the server orders them (backups.md), for
 * the backup step a migration gate asks for (Phase 6 D12). Only `completed` rows can be named in
 * `backup_id`; the freshness the gate wants is the server's answer, never computed here.
 */
export async function listCompletedBackups(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<BackupListItem[]> {
  const data = await listBackups(client, connectionId, { limit: 50, offset: 0 }, signal);
  return data.backups.filter((backup) => backup.status === "completed");
}

export async function createBackup(
  client: Client,
  connectionId: string,
  body: CreateBackupRequest,
  signal?: AbortSignal
): Promise<BackupCreatedResponse> {
  const { data } = await createBackupEndpointApiV1BackupsConnectionIdPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

export async function getBackup(
  client: Client,
  connectionId: string,
  backupId: string,
  signal?: AbortSignal
): Promise<BackupDetailResponse> {
  const { data } = await getBackupApiV1BackupsConnectionIdBackupIdGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, backup_id: backupId },
    signal,
  });
  return data;
}

export async function deleteBackup(
  client: Client,
  connectionId: string,
  backupId: string,
  signal?: AbortSignal
): Promise<void> {
  await deleteBackupApiV1BackupsConnectionIdBackupIdDelete({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, backup_id: backupId },
    signal,
  });
}

/**
 * `GET /backups/{connection_id}/{backup_id}/download`: leaves the body unread so callers inspect
 * `Content-Type` (`application/json` presigned link vs `application/gzip` streamed bytes, D3).
 */
export async function downloadBackup(
  client: Client,
  connectionId: string,
  backupId: string,
  query?: { part?: number },
  signal?: AbortSignal
): Promise<Response> {
  const result = await downloadBackupApiV1BackupsConnectionIdBackupIdDownloadGet({
    client,
    throwOnError: true,
    parseAs: "stream",
    path: { connection_id: connectionId, backup_id: backupId },
    query,
    signal,
  });
  if (!result.response) throw toApiError(null);
  return result.response;
}

export async function importSignedBackup(
  client: Client,
  connectionId: string,
  file: Blob | File,
  signal?: AbortSignal
): Promise<BackupImportedResponse> {
  const { data } = await importSignedBackupApiV1BackupsImportPost({
    client,
    throwOnError: true,
    body: { connection_id: connectionId, file },
    signal,
  });
  return data;
}

export async function getBackupHealth(
  client: Client,
  connectionId: string,
  backupId: string,
  signal?: AbortSignal
): Promise<BackupHealthResponse> {
  const { data } = await getBackupHealthApiV1BackupsConnectionIdBackupIdHealthGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, backup_id: backupId },
    signal,
  });
  return data;
}

export async function triggerBackupDrill(
  client: Client,
  connectionId: string,
  backupId: string,
  signal?: AbortSignal
): Promise<BackupDrillQueued> {
  const { data } = await triggerFullRestoreDrillApiV1BackupsConnectionIdBackupIdHealthDrillPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, backup_id: backupId },
    signal,
  });
  return data;
}

export async function diffBackups(
  client: Client,
  connectionId: string,
  body: DiffBackupsRequest,
  signal?: AbortSignal
): Promise<BackupDiffResponse> {
  const { data } = await diffBackupsEndpointApiV1BackupsConnectionIdDiffPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

export async function getBackupSchedule(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<ScheduleResponse> {
  const { data } = await getScheduleApiV1BackupsConnectionIdScheduleGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

export async function saveBackupSchedule(
  client: Client,
  connectionId: string,
  body: CreateScheduleRequest,
  signal?: AbortSignal
): Promise<ScheduleSavedResponse> {
  const { data } = await createOrUpdateScheduleApiV1BackupsConnectionIdSchedulePost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

export async function deleteBackupSchedule(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<void> {
  await deleteScheduleApiV1BackupsConnectionIdScheduleDelete({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
}

export async function getRestoreProposal(
  client: Client,
  connectionId: string,
  backupId: string,
  signal?: AbortSignal
): Promise<RestoreProposalResponse> {
  const { data } = await restoreProposalEndpointApiV1BackupsConnectionIdBackupIdRestoreProposalPost(
    {
      client,
      throwOnError: true,
      path: { connection_id: connectionId, backup_id: backupId },
      query: { format: "json" },
      signal,
    }
  );
  return data;
}

/** `POST /backups/{connection_id}/{backup_id}/restore-proposal?format=sql`: plain-text SQL delta. */
export async function getRestoreProposalSql(
  client: Client,
  connectionId: string,
  backupId: string,
  signal?: AbortSignal
): Promise<string> {
  const { data } = await restoreProposalEndpointApiV1BackupsConnectionIdBackupIdRestoreProposalPost(
    {
      client,
      throwOnError: true,
      parseAs: "text",
      path: { connection_id: connectionId, backup_id: backupId },
      query: { format: "sql" },
      signal,
    }
  );
  return data as unknown as string;
}

export async function listRestoreSessions(
  client: Client,
  connectionId: string,
  query?: { open?: boolean; limit?: number },
  signal?: AbortSignal
): Promise<RestoreSessionListResponse> {
  const { data } = await listRestoreSessionsEndpointApiV1BackupsConnectionIdRestoreSessionsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

export async function createRestoreSession(
  client: Client,
  connectionId: string,
  backupId: string,
  body: CreateRestoreSessionRequest,
  signal?: AbortSignal
): Promise<RestoreSessionResponse> {
  const { data } =
    await createRestoreSessionEndpointApiV1BackupsConnectionIdBackupIdRestoreSessionsPost({
      client,
      throwOnError: true,
      path: { connection_id: connectionId, backup_id: backupId },
      body,
      signal,
    });
  return data;
}

export async function getRestoreSession(
  client: Client,
  restoreSessionId: string,
  signal?: AbortSignal
): Promise<RestoreSessionResponse> {
  const { data } = await getRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdGet({
    client,
    throwOnError: true,
    path: { restore_session_id: restoreSessionId },
    signal,
  });
  return data;
}

export async function preflightRestoreSession(
  client: Client,
  restoreSessionId: string,
  signal?: AbortSignal
): Promise<RestoreJobQueuedResponse> {
  const { data } =
    await preflightRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdPreflightPost({
      client,
      throwOnError: true,
      path: { restore_session_id: restoreSessionId },
      signal,
    });
  return data;
}

export async function stageRestoreSnapshot(
  client: Client,
  restoreSessionId: string,
  signal?: AbortSignal
): Promise<RestoreSessionResponse> {
  const { data } =
    await stagePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotPost({
      client,
      throwOnError: true,
      path: { restore_session_id: restoreSessionId },
      signal,
    });
  return data;
}

export async function acknowledgeRestoreSnapshot(
  client: Client,
  restoreSessionId: string,
  body: SnapshotAcknowledgementRequest,
  signal?: AbortSignal
): Promise<RestoreSessionResponse> {
  const { data } =
    await acknowledgePreRestoreSnapshotEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSnapshotAckPost(
      {
        client,
        throwOnError: true,
        path: { restore_session_id: restoreSessionId },
        body,
        signal,
      }
    );
  return data;
}

export async function simulateRestoreRewind(
  client: Client,
  restoreSessionId: string,
  signal?: AbortSignal
): Promise<RewindSimulationResponse> {
  const { data } =
    await simulateRewindEndpointApiV1BackupsRestoreSessionsRestoreSessionIdSimulateRewindPost({
      client,
      throwOnError: true,
      path: { restore_session_id: restoreSessionId },
      signal,
    });
  return data;
}

export async function startRestoreSession(
  client: Client,
  restoreSessionId: string,
  body: RestoreExecutionRequest,
  signal?: AbortSignal
): Promise<RestoreJobQueuedResponse> {
  const { data } =
    await startRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdStartPost({
      client,
      throwOnError: true,
      path: { restore_session_id: restoreSessionId },
      body,
      signal,
    });
  return data;
}

export async function abortRestoreSession(
  client: Client,
  restoreSessionId: string,
  signal?: AbortSignal
): Promise<RestoreSessionResponse> {
  const { data } =
    await abortRestoreSessionEndpointApiV1BackupsRestoreSessionsRestoreSessionIdAbortPost({
      client,
      throwOnError: true,
      path: { restore_session_id: restoreSessionId },
      signal,
    });
  return data;
}

export async function recreateRestoreTables(
  client: Client,
  connectionId: string,
  backupId: string,
  body: RecreateTablesRequest,
  signal?: AbortSignal
): Promise<RecreateTablesResponse> {
  const { data } =
    await recreateTablesFromBackupEndpointApiV1BackupsConnectionIdBackupIdRecreateTablesPost({
      client,
      throwOnError: true,
      path: { connection_id: connectionId, backup_id: backupId },
      body,
      signal,
    });
  return data;
}

export async function getRestoreJobStatus(
  client: Client,
  jobId: string,
  signal?: AbortSignal
): Promise<RestoreJobResponse> {
  const { data } = await getRestoreJobStatusApiV1BackupsRestoreJobIdStatusGet({
    client,
    throwOnError: true,
    path: { job_id: jobId },
    signal,
  });
  return data;
}

export async function getStorageConfig(
  client: Client,
  signal?: AbortSignal
): Promise<StorageConfigState> {
  const { data } = await getStorageConfigApiV1BackupsStorageGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

export async function setStorageConfig(
  client: Client,
  body: StorageConfigRequest,
  signal?: AbortSignal
): Promise<StorageConfigResponse> {
  const { data } = await setStorageConfigApiV1BackupsStoragePut({
    client,
    throwOnError: true,
    body,
    signal,
  });
  return data;
}

export async function disableStorageConfig(
  client: Client,
  signal?: AbortSignal
): Promise<StorageDisabledResponse> {
  const { data } = await disableStorageConfigApiV1BackupsStorageDelete({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

export async function rotateStorageCredentials(
  client: Client,
  body: RotateCredentialsRequest,
  signal?: AbortSignal
): Promise<StorageConfigResponse> {
  const { data } = await rotateStorageCredentialsApiV1BackupsStorageCredentialsPatch({
    client,
    throwOnError: true,
    body,
    signal,
  });
  return data;
}

export async function setStorageLimit(
  client: Client,
  body: StorageLimitRequest,
  signal?: AbortSignal
): Promise<StorageLimitResponse> {
  const { data } = await setStorageLimitApiV1BackupsStorageLimitPatch({
    client,
    throwOnError: true,
    body,
    signal,
  });
  return data;
}

/**
 * `GET /backups/storage/summary`, admin and above (backups.md): the workspace's backup storage in
 * Calyphant's pool and in external buckets, against the plan's limit.
 */
export async function getStorageSummary(
  client: Client,
  signal?: AbortSignal
): Promise<StorageSummaryResponse> {
  const { data } = await getStorageSummaryApiV1BackupsStorageSummaryGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}
