import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  HttpMigrationGeneratedBy,
  Migration,
  MigrationApplyStatusResponse,
  MigrationConflictReport,
  MigrationStatusLabel,
  MigrationTimelineState,
  MigrationValidationResponse,
} from "../types";

export interface MigrationListQuery {
  applied?: boolean;
  limit?: number;
  offset?: number;
}

export interface MigrationResolveInput {
  strategy: "accept" | "rebase" | "skip" | "squash";
  target_migration_id?: string | null;
}

export interface HttpMigrationCreateInput {
  label: string;
  up_sql: string;
  down_sql?: string;
  generated_by?: HttpMigrationGeneratedBy;
}

export type ManualMigrationCreateInput = Omit<HttpMigrationCreateInput, "generated_by">;

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export class MigrationsApi {
  constructor(private client: ApiClient) {}

  list(connectionId: string, query?: MigrationListQuery): Promise<ApiResult<Migration[]>> {
    const normalizedQuery = this.normalizeListQuery(query);
    return this.client.request(`/migrations/${connectionId}`, {
      query: normalizedQuery as
        | Record<
            string,
            string | number | boolean | Array<string | number | boolean> | null | undefined
          >
        | undefined,
    });
  }

  conflicts(connectionId: string): Promise<ApiResult<MigrationConflictReport>> {
    return this.client.request(`/migrations/${connectionId}/conflicts`);
  }

  applyStatus(connectionId: string): Promise<ApiResult<MigrationApplyStatusResponse>> {
    return this.client.request(`/migrations/${connectionId}/apply-status`);
  }

  validate(
    connectionId: string,
    body: { up_sql: string }
  ): Promise<ApiResult<MigrationValidationResponse>> {
    return this.client.request(`/migrations/${connectionId}/validate`, {
      method: "POST",
      body,
    });
  }

  create(connectionId: string, body: HttpMigrationCreateInput): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${connectionId}`, {
      method: "POST",
      body,
      expectedStatuses: [201],
    });
  }

  createManual(
    connectionId: string,
    body: ManualMigrationCreateInput
  ): Promise<ApiResult<Migration>> {
    return this.create(connectionId, { ...body, generated_by: "manual" });
  }

  get(connectionId: string, migrationId: string): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}`);
  }

  delete(connectionId: string, migrationId: string): Promise<ApiResult<void>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  apply<T = Migration>(
    connectionId: string,
    migrationId: string,
    force_apply = false
  ): Promise<ApiResult<T>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}/apply`, {
      method: "POST",
      body: { force_apply },
    });
  }

  rollback(connectionId: string, migrationId: string): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}/rollback`, {
      method: "POST",
    });
  }

  resolve(
    connectionId: string,
    migrationId: string,
    body: MigrationResolveInput
  ): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}/resolve`, {
      method: "POST",
      body,
    });
  }

  applyAll<T = Migration[]>(connectionId: string, force_apply = false): Promise<ApiResult<T>> {
    return this.client.request(`/migrations/${connectionId}/apply-all`, {
      method: "POST",
      body: { force_apply },
    });
  }

  export(
    connectionId: string,
    migrationId: string
  ): Promise<ApiResult<{ filename: string; content: string }>> {
    return this.client.request(`/migrations/${connectionId}/${migrationId}/export`);
  }

  validateListQuery(query?: MigrationListQuery): ValidationResult {
    const errors: string[] = [];
    if (!query) return { valid: true, errors };

    if (query.limit != null && (query.limit < 1 || query.limit > 500)) {
      errors.push("limit must be between 1 and 500.");
    }

    if (query.offset != null && query.offset < 0) {
      errors.push("offset must be zero or greater.");
    }

    return { valid: errors.length === 0, errors };
  }

  validateResolveInput(input: MigrationResolveInput): ValidationResult {
    const errors: string[] = [];
    const requiresTarget = input.strategy === "rebase" || input.strategy === "squash";

    if (requiresTarget && !input.target_migration_id) {
      errors.push("target_migration_id is required for rebase and squash strategies.");
    }

    if (!requiresTarget && input.target_migration_id) {
      errors.push("target_migration_id should be omitted for accept and skip strategies.");
    }

    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "insufficient_privileges"
    | "conflict_blocking"
    | "syntax_invalid"
    | "already_applied"
    | "rollback_not_allowed"
    | "not_found"
    | "execution_failed"
    | "invalid_request"
    | "unknown" {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 403) return "insufficient_privileges";
    if (failure.meta.status === 500) return "execution_failed";

    if (failure.meta.status === 400) {
      const message =
        `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
      if (message.includes("conflict")) return "conflict_blocking";
      if (message.includes("syntax")) return "syntax_invalid";
      if (message.includes("already applied")) return "already_applied";
      if (
        message.includes("rollback") ||
        message.includes("down sql") ||
        message.includes("not applied")
      ) {
        return "rollback_not_allowed";
      }
      return "invalid_request";
    }

    return "unknown";
  }

  classifyMigrationState(migration: Migration): "success" | "warning" | "error" {
    if (migration.error) return "error";
    if (
      !migration.syntax_valid ||
      migration.has_conflict ||
      this.timelineState(migration) === "pending_archived"
    ) {
      return "warning";
    }
    return "success";
  }

  timelineState(migration: Migration): MigrationTimelineState {
    switch (migration.status_label) {
      case "Active/Applied":
        return "applied_active";
      case "Unapplied/Active":
        return "pending_active";
      case "Archived/Orphaned":
        return "pending_archived";
      default:
        return this.inferTimelineState(migration.applied, migration.status_label);
    }
  }

  canApply(migration: Migration): boolean {
    return this.timelineState(migration) === "pending_active";
  }

  shouldDisplayInApplyQueue(migration: Migration): boolean {
    return this.canApply(migration);
  }

  private inferTimelineState(
    applied: boolean,
    statusLabel?: MigrationStatusLabel | null
  ): MigrationTimelineState {
    if (applied) return "applied_active";
    if (statusLabel === "Archived/Orphaned") return "pending_archived";
    return "pending_active";
  }

  private normalizeListQuery(query?: MigrationListQuery): MigrationListQuery | undefined {
    if (!query) return undefined;

    const normalized: MigrationListQuery = { ...query };
    if (normalized.limit != null) normalized.limit = Math.min(Math.max(normalized.limit, 1), 500);
    if (normalized.offset != null) normalized.offset = Math.max(normalized.offset, 0);
    return normalized;
  }
}
