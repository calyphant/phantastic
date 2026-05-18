import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ManualMigrationCreateRequest,
  Migration,
  MigrationApplyRequest,
  MigrationApplyStatusResponse,
  MigrationConflictReport,
  MigrationCreateRequest,
  MigrationExportResponse,
  MigrationFailureKind,
  MigrationInputValidationResult,
  MigrationListQuery,
  MigrationResolveRequest,
  SchemaChangeConflictOption,
  MigrationStatusLabel,
  MigrationTimelineState,
  MigrationValidateRequest,
  MigrationValidationResponse,
} from "../types";

export type {
  ManualMigrationCreateRequest,
  MigrationApplyRequest,
  MigrationCreateRequest,
  MigrationExportResponse,
  MigrationFailureKind,
  MigrationInputValidationResult,
  MigrationListQuery,
  MigrationResolveRequest,
  SchemaChangeConflictOption,
} from "../types";

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

function queryRecord(
  query?: MigrationListQuery
):
  | Record<string, string | number | boolean | Array<string | number | boolean> | null | undefined>
  | undefined {
  return query as
    | Record<
        string,
        string | number | boolean | Array<string | number | boolean> | null | undefined
      >
    | undefined;
}

export class MigrationsApi {
  constructor(private client: ApiClient) {}

  list(connectionId: string, query?: MigrationListQuery): Promise<ApiResult<Migration[]>> {
    const normalizedQuery = this.normalizeListQuery(query);
    return this.client.request(`/migrations/${pathPart(connectionId)}`, {
      query: queryRecord(normalizedQuery),
    });
  }

  conflicts(connectionId: string): Promise<ApiResult<MigrationConflictReport>> {
    return this.client.request(`/migrations/${pathPart(connectionId)}/conflicts`);
  }

  applyStatus(connectionId: string): Promise<ApiResult<MigrationApplyStatusResponse>> {
    return this.client.request(`/migrations/${pathPart(connectionId)}/apply-status`);
  }

  validate(
    connectionId: string,
    body: MigrationValidateRequest
  ): Promise<ApiResult<MigrationValidationResponse>> {
    return this.client.request(`/migrations/${pathPart(connectionId)}/validate`, {
      method: "POST",
      body: (body),
    });
  }

  create(connectionId: string, body: MigrationCreateRequest): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${pathPart(connectionId)}`, {
      method: "POST",
      body: (body),
      expectedStatuses: [201],
    });
  }

  createManual(
    connectionId: string,
    body: ManualMigrationCreateRequest
  ): Promise<ApiResult<Migration>> {
    return this.create(connectionId, {
      ...(body),
      generated_by: "manual",
    });
  }

  get(connectionId: string, migrationId: string): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${pathPart(connectionId)}/${pathPart(migrationId)}`);
  }

  delete(connectionId: string, migrationId: string): Promise<ApiResult<void>> {
    return this.client.request(`/migrations/${pathPart(connectionId)}/${pathPart(migrationId)}`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  apply<T = Migration>(
    connectionId: string,
    migrationId: string,
    body: MigrationApplyRequest = { force_apply: false }
  ): Promise<ApiResult<T>> {
    return this.client.request(
      `/migrations/${pathPart(connectionId)}/${pathPart(migrationId)}/apply`,
      {
        method: "POST",
        body: (body),
      }
    );
  }

  rollback(connectionId: string, migrationId: string): Promise<ApiResult<Migration>> {
    return this.client.request(
      `/migrations/${pathPart(connectionId)}/${pathPart(migrationId)}/rollback`,
      {
        method: "POST",
      }
    );
  }

  resolve(
    connectionId: string,
    migrationId: string,
    body: MigrationResolveRequest
  ): Promise<ApiResult<Migration>> {
    return this.client.request(
      `/migrations/${pathPart(connectionId)}/${pathPart(migrationId)}/resolve`,
      {
        method: "POST",
        body: (body),
      }
    );
  }

  applyAll<T = Migration[]>(
    connectionId: string,
    body: MigrationApplyRequest = { force_apply: false }
  ): Promise<ApiResult<T>> {
    return this.client.request(`/migrations/${pathPart(connectionId)}/apply-all`, {
      method: "POST",
      body: (body),
    });
  }

  export(connectionId: string, migrationId: string): Promise<ApiResult<MigrationExportResponse>> {
    return this.client.request(
      `/migrations/${pathPart(connectionId)}/${pathPart(migrationId)}/export`
    );
  }

  validateListQuery(query?: MigrationListQuery): MigrationInputValidationResult {
    const errors: string[] = [];
    if (!query) return { valid: true, errors };

    if (
      query.limit != null &&
      (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 500)
    ) {
      errors.push("limit must be an integer between 1 and 500.");
    }

    if (query.offset != null && (!Number.isInteger(query.offset) || query.offset < 0)) {
      errors.push("offset must be an integer greater than or equal to zero.");
    }

    return { valid: errors.length === 0, errors };
  }

  validateCreateInput(input: MigrationCreateRequest): MigrationInputValidationResult {
    const errors: string[] = [];
    if (!input.label.trim()) errors.push("label is required.");
    if (!input.up_sql.trim()) errors.push("up_sql is required.");
    return { valid: errors.length === 0, errors };
  }

  validateResolveInput(
    input: MigrationResolveRequest,
    conflictOptions?: SchemaChangeConflictOption[] | null
  ): MigrationInputValidationResult {
    const errors: string[] = [];
    const selectedOption =
      conflictOptions?.find((option) => option.strategy === input.strategy) ?? null;
    const requiresTarget =
      selectedOption?.requires_target_migration ??
      (input.strategy === "rebase" || input.strategy === "squash");
    const requiresReason =
      selectedOption?.requires_reason ?? (input.strategy === "skip" || input.strategy === "squash");
    const requiresConfirmation = selectedOption?.requires_confirmation ?? false;

    if (requiresTarget && !input.target_migration_id) {
      errors.push("target_migration_id is required for this resolve strategy.");
    }

    if (!requiresTarget && input.target_migration_id) {
      errors.push("target_migration_id should be omitted for this resolve strategy.");
    }

    if (requiresReason && !input.reason?.trim()) {
      errors.push("reason is required for this resolve strategy.");
    }

    if (requiresConfirmation && input.confirmed !== true) {
      errors.push("confirmed must be true for this resolve strategy.");
    }

    if (input.confirmed === true && !input.confirm_token?.trim()) {
      errors.push("confirm_token is required when confirmed is true.");
    }

    if (selectedOption?.disabled_reason) {
      errors.push(
        `this resolve strategy is currently unavailable: ${selectedOption.disabled_reason}`
      );
    }

    return { valid: errors.length === 0, errors };
  }

  validateApplyInput(input: MigrationApplyRequest): MigrationInputValidationResult {
    const errors: string[] = [];

    if (input.force_apply === true && !input.force_reason?.trim()) {
      errors.push("force_reason is required when force_apply is true.");
    }

    if (input.confirmed === true && !input.confirm_token?.trim()) {
      errors.push("confirm_token is required when confirmed is true.");
    }

    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): MigrationFailureKind {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 403) return "insufficient_privileges";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 500) return "execution_failed";

    if (failure.meta.status === 400 || failure.meta.status === 409 || failure.meta.status === 422) {
      const message =
        `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
      if (message.includes("apply lease") || message.includes("currently applying")) {
        return "apply_lease_active";
      }
      if (
        message.includes("parent") ||
        message.includes("out of order") ||
        message.includes("predecessor")
      ) {
        return "apply_order_blocked";
      }
      if (message.includes("confirm_token") || message.includes("requires confirmation")) {
        return "requires_confirmation";
      }
      if (message.includes("stale_schema") || message.includes("schema epoch"))
        return "stale_schema";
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
    if (normalized.limit != null)
      normalized.limit = Math.min(Math.max(Math.trunc(normalized.limit), 1), 500);
    if (normalized.offset != null) normalized.offset = Math.max(Math.trunc(normalized.offset), 0);
    return normalized;
  }
}
