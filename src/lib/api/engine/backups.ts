import type { ApiClient } from "../client";
import type {
  ApiResult,
  BackupsCreateBackupRequest,
  BackupsCreateBackupResponse,
  BackupsDeleteBackupResponse,
  BackupsDeleteScheduleResponse,
  BackupsDiffBackupsRequest,
  BackupsDiffBackupsResponse,
  BackupsDownloadResponse,
  BackupsListBackupsParams,
  BackupsListBackupsResponse,
  BackupsRestoreBackupRequest,
  BackupsRestoreJobStatusResponse,
  BackupsScheduleRequest,
  BackupsScheduleResponse,
  BackupsScheduleSummaryResponse,
} from "../types";

const BACKUPS_BASE = "/backups";

export class BackupsApi {
  constructor(private readonly client: ApiClient) {}

  getConnection(
    connectionId: string,
    accessToken?: string | null
  ): Promise<ApiResult<BackupsListBackupsResponse>> {
    return this.listBackups(connectionId, {}, accessToken);
  }

  listBackups(
    connectionId: string,
    params: BackupsListBackupsParams = {},
    accessToken?: string | null
  ): Promise<ApiResult<BackupsListBackupsResponse>> {
    return this.client.request<BackupsListBackupsResponse>(
      `${BACKUPS_BASE}/${connectionId}${queryString(params)}`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        expectedStatuses: [200],
      }
    );
  }

  createBackup(
    connectionId: string,
    body: BackupsCreateBackupRequest,
    accessToken?: string | null
  ): Promise<ApiResult<BackupsCreateBackupResponse>> {
    return this.client.request<BackupsCreateBackupResponse>(`${BACKUPS_BASE}/${connectionId}`, {
      method: "POST",
      body,
      token: accessToken,
      auth: accessToken === undefined,
      expectedStatuses: [202],
    });
  }

  restoreBackup(
    connectionId: string,
    backupId: string,
    body: BackupsRestoreBackupRequest = {},
    accessToken?: string | null
  ): Promise<ApiResult<BackupsRestoreJobStatusResponse>> {
    return this.client.request<BackupsRestoreJobStatusResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}/restore`,
      {
        method: "POST",
        body,
        token: accessToken,
        auth: accessToken === undefined,
        expectedStatuses: [202],
      }
    );
  }

  getRestoreJobStatus(
    jobId: string,
    accessToken?: string | null
  ): Promise<ApiResult<BackupsRestoreJobStatusResponse>> {
    return this.client.request<BackupsRestoreJobStatusResponse>(
      `${BACKUPS_BASE}/restore/${jobId}/status`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        expectedStatuses: [200],
      }
    );
  }

  downloadBackup(
    connectionId: string,
    backupId: string,
    part = 1,
    accessToken?: string | null
  ): Promise<ApiResult<BackupsDownloadResponse>> {
    return this.client.request<BackupsDownloadResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}/download${queryString({ part })}`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        expectedStatuses: [200],
      }
    );
  }

  diffBackups(
    connectionId: string,
    body: BackupsDiffBackupsRequest,
    accessToken?: string | null
  ): Promise<ApiResult<BackupsDiffBackupsResponse>> {
    return this.client.request<BackupsDiffBackupsResponse>(`${BACKUPS_BASE}/${connectionId}/diff`, {
      method: "POST",
      body,
      token: accessToken,
      auth: accessToken === undefined,
      expectedStatuses: [200],
    });
  }

  deleteBackup(
    connectionId: string,
    backupId: string,
    accessToken?: string | null
  ): Promise<ApiResult<BackupsDeleteBackupResponse>> {
    return this.client.request<BackupsDeleteBackupResponse>(
      `${BACKUPS_BASE}/${connectionId}/${backupId}`,
      {
        method: "DELETE",
        token: accessToken,
        auth: accessToken === undefined,
        expectedStatuses: [204],
      }
    );
  }

  createOrUpdateSchedule(
    connectionId: string,
    body: BackupsScheduleRequest,
    accessToken?: string | null
  ): Promise<ApiResult<BackupsScheduleSummaryResponse>> {
    return this.client.request<BackupsScheduleSummaryResponse>(
      `${BACKUPS_BASE}/${connectionId}/schedule`,
      {
        method: "POST",
        body,
        token: accessToken,
        auth: accessToken === undefined,
        expectedStatuses: [201],
      }
    );
  }

  getSchedule(
    connectionId: string,
    accessToken?: string | null
  ): Promise<ApiResult<BackupsScheduleResponse>> {
    return this.client.request<BackupsScheduleResponse>(
      `${BACKUPS_BASE}/${connectionId}/schedule`,
      {
        token: accessToken,
        auth: accessToken === undefined,
        expectedStatuses: [200],
      }
    );
  }

  deleteSchedule(
    connectionId: string,
    accessToken?: string | null
  ): Promise<ApiResult<BackupsDeleteScheduleResponse>> {
    return this.client.request<BackupsDeleteScheduleResponse>(
      `${BACKUPS_BASE}/${connectionId}/schedule`,
      {
        method: "DELETE",
        token: accessToken,
        auth: accessToken === undefined,
        expectedStatuses: [204],
      }
    );
  }
}

function queryString(params: object): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) query.set(key, String(value));
  }
  const serialized = query.toString();
  return serialized ? `?${serialized}` : "";
}
