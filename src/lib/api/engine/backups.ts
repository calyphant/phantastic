import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  BackupRecord,
  BackupRestoreJob,
  BackupSchedule,
  SchemaDiffResult,
} from "../types";

export class BackupsApi {
  constructor(private client: ApiClient) {}

  list(connectionId: string): Promise<ApiResult<{ backups: BackupRecord[] }>> {
    return this.client.request(`/backups/${connectionId}`);
  }

  create(
    connectionId: string,
    body: { label: string; format: "calyph" | "sql"; schema_only?: boolean }
  ) {
    return this.client.request<{
      id: string;
      status: "pending";
      size_bytes: null;
      part_count: number;
      schema_version: string | null;
      schema_order_index: number | null;
    }>(`/backups/${connectionId}`, {
      method: "POST",
      body,
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  restore(
    connectionId: string,
    backupId: string,
    body: {
      strategy: "skip" | "overwrite" | "review" | null;
      restore_session_id?: string;
      per_row_overrides?: Record<string, unknown> | null;
    }
  ) {
    return this.client.request<BackupRestoreJob>(`/backups/${connectionId}/${backupId}/restore`, {
      method: "POST",
      body,
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  restoreStatus(jobId: string) {
    return this.client.request<BackupRestoreJob>(`/backups/restore/${jobId}/status`);
  }

  download(connectionId: string, backupId: string, part = 1) {
    return this.client.request<{
      url: string;
      expires_in: number;
      part: number;
      total_parts: number;
    }>(`/backups/${connectionId}/${backupId}/download`, { query: { part } });
  }

  diff(connectionId: string, body: { backup_a_id: string; backup_b_id: string }) {
    return this.client.request<SchemaDiffResult>(`/backups/${connectionId}/diff`, {
      method: "POST",
      body,
    });
  }

  delete(connectionId: string, backupId: string): Promise<ApiResult<void>> {
    return this.client.request(`/backups/${connectionId}/${backupId}`, {
      method: "DELETE",
      responseType: "void",
    });
  }

  schedule(
    connectionId: string,
    body: { cron: string; label_template: string; format: "calyph" | "sql"; schema_only?: boolean }
  ) {
    return this.client.request<BackupSchedule>(`/backups/${connectionId}/schedule`, {
      method: "POST",
      body,
      expectedStatuses: [201],
    });
  }

  getSchedule(connectionId: string) {
    return this.client.request<BackupSchedule>(`/backups/${connectionId}/schedule`);
  }

  deleteSchedule(connectionId: string): Promise<ApiResult<void>> {
    return this.client.request(`/backups/${connectionId}/schedule`, {
      method: "DELETE",
      responseType: "void",
    });
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "invalid_request"
    | "storage_limit"
    | "concurrent_backup"
    | "concurrent_job_limit"
    | "tier_forbidden"
    | "not_found"
    | "unknown" {
    if (failure.meta.status === 400) return "invalid_request";
    if (failure.meta.status === 402) return "storage_limit";
    if (failure.meta.status === 403) return "tier_forbidden";
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 409) return "concurrent_backup";
    if (failure.meta.status === 429) return "concurrent_job_limit";
    return "unknown";
  }
}
