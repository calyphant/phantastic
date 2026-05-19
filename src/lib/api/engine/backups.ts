import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  BackupCreateRequest,
  BackupCreateResponse,
  BackupDiffRequest,
  BackupDownloadResponse,
  BackupFailureKind,
  BackupListResponse,
  BackupRestoreJob,
  BackupRestoreRequest,
  BackupSchedule,
  BackupScheduleRequest,
  BackupValidationResult,
  SchemaChangeResult,
  SchemaDiffResult,
} from "../types";

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

export class BackupsApi {
  constructor(private client: ApiClient) {}

  list(connectionId: string): Promise<ApiResult<BackupListResponse>> {
    return this.client.request(`/backups/${pathPart(connectionId)}`);
  }

  create(
    connectionId: string,
    body: BackupCreateRequest
  ): Promise<ApiResult<BackupCreateResponse>> {
    return this.client.request<BackupCreateResponse>(`/backups/${pathPart(connectionId)}`, {
      method: "POST",
      body,
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  restore(
    connectionId: string,
    backupId: string,
    body: BackupRestoreRequest
  ): Promise<ApiResult<BackupRestoreJob>> {
    return this.client.request<BackupRestoreJob>(
      `/backups/${pathPart(connectionId)}/${pathPart(backupId)}/restore`,
      {
        method: "POST",
        body,
        expectedStatuses: [202],
        successLevelByStatus: { 202: "info" },
      }
    );
  }

  restoreStatus(jobId: string): Promise<ApiResult<BackupRestoreJob>> {
    return this.client.request<BackupRestoreJob>(`/backups/restore/${pathPart(jobId)}/status`);
  }


  restoreSchemaChange(result: BackupRestoreJob["result"]): SchemaChangeResult | null {
    if (!result || result.phase !== 2) return null;
    return result.schema_change ?? null;
  }

  download(
    connectionId: string,
    backupId: string,
    part = 1
  ): Promise<ApiResult<BackupDownloadResponse>> {
    return this.client.request<BackupDownloadResponse>(
      `/backups/${pathPart(connectionId)}/${pathPart(backupId)}/download`,
      { query: { part: Math.max(1, Math.trunc(part)) } }
    );
  }

  diff(connectionId: string, body: BackupDiffRequest): Promise<ApiResult<SchemaDiffResult>> {
    return this.client.request<SchemaDiffResult>(`/backups/${pathPart(connectionId)}/diff`, {
      method: "POST",
      body,
    });
  }

  delete(connectionId: string, backupId: string): Promise<ApiResult<void>> {
    return this.client.request(`/backups/${pathPart(connectionId)}/${pathPart(backupId)}`, {
      method: "DELETE",
      responseType: "void",
    });
  }

  schedule(connectionId: string, body: BackupScheduleRequest): Promise<ApiResult<BackupSchedule>> {
    return this.client.request<BackupSchedule>(`/backups/${pathPart(connectionId)}/schedule`, {
      method: "POST",
      body,
      expectedStatuses: [201],
    });
  }

  getSchedule(connectionId: string): Promise<ApiResult<BackupSchedule>> {
    return this.client.request<BackupSchedule>(`/backups/${pathPart(connectionId)}/schedule`);
  }

  deleteSchedule(connectionId: string): Promise<ApiResult<void>> {
    return this.client.request(`/backups/${pathPart(connectionId)}/schedule`, {
      method: "DELETE",
      responseType: "void",
    });
  }

  validateCreateInput(input: BackupCreateRequest): BackupValidationResult {
    const errors: string[] = [];
    if (!input.label.trim()) errors.push("label is required.");
    if (input.format !== "calyph" && input.format !== "sql") {
      errors.push("format must be 'calyph' or 'sql'.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateRestoreInput(input: BackupRestoreRequest): BackupValidationResult {
    const errors: string[] = [];
    const strategy = input.strategy;
    if (
      strategy !== null &&
      strategy !== "skip" &&
      strategy !== "overwrite" &&
      strategy !== "review"
    ) {
      errors.push("strategy must be null, 'skip', 'overwrite', or 'review'.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): BackupFailureKind {
    if (failure.meta.status === 400 || failure.meta.status === 422) return "invalid_request";
    if (failure.meta.status === 402) return "storage_limit";
    if (failure.meta.status === 403) return "tier_forbidden";
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 409) return "concurrent_backup";
    if (failure.meta.status === 429) return "concurrent_job_limit";
    return "unknown";
  }
}
