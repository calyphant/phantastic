import type { ApiClient } from "../client";
import {
  decodeConflictReportContract,
  decodeMigrationActionContract,
} from "../schema-change";
import type {
  ApiFailure,
  ApiResult,
  ManualMigrationCreateRequest,
  Migration,
  MigrationApplyAllResult,
  MigrationApplyRequest,
  MigrationApplyResult,
  MigrationApplyStatusResponse,
  MigrationConflictReport,
  MigrationCreateRequest,
  MigrationExportResponse,
  MigrationFailureKind,
  MigrationInputValidationResult,
  MigrationListQuery,
  MigrationResolveRequest,
  SchemaChangeConflictOption,
  SchemaChangeNextAction,
  MigrationStatusLabel,
  MigrationTimelineState,
  MigrationValidateRequest,
  MigrationValidationResponse,
} from "../types";

export type {
  ManualMigrationCreateRequest,
  MigrationApplyAllResult,
  MigrationApplyRequest,
  MigrationApplyResult,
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

  private async requestDecodedMutation<T>(
    path: string,
    options: Parameters<ApiClient["request"]>[1]
  ): Promise<ApiResult<T>> {
    const result = await this.client.request<T>(path, options);
    if (!result.ok) return result;
    const decoded = decodeMigrationActionContract(result.data);
    return decoded ? ({ ...result, data: decoded as T }) : result;
  }

  private async requestDecodedConflicts(
    path: string
  ): Promise<ApiResult<MigrationConflictReport>> {
    const result = await this.client.request<MigrationConflictReport>(path);
    if (!result.ok) return result;
    const decoded = decodeConflictReportContract(result.data);
    return decoded ? { ...result, data: decoded } : result;
  }

  list(connectionId: string, query?: MigrationListQuery): Promise<ApiResult<Migration[]>> {
    const normalizedQuery = this.normalizeListQuery(query);
    return this.client.request(`/migrations/${pathPart(connectionId)}`, {
      query: queryRecord(normalizedQuery),
    });
  }

  conflicts(connectionId: string): Promise<ApiResult<MigrationConflictReport>> {
    return this.requestDecodedConflicts(`/migrations/${pathPart(connectionId)}/conflicts`);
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
      body: body,
    });
  }

  create(connectionId: string, body: MigrationCreateRequest): Promise<ApiResult<Migration>> {
    return this.client.request(`/migrations/${pathPart(connectionId)}`, {
      method: "POST",
      body: body,
      expectedStatuses: [201],
    });
  }

  createManual(
    connectionId: string,
    body: ManualMigrationCreateRequest
  ): Promise<ApiResult<Migration>> {
    return this.create(connectionId, {
      ...body,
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

  apply<T = MigrationApplyResult>(
    connectionId: string,
    migrationId: string,
    body: MigrationApplyRequest = { force_apply: false }
  ): Promise<ApiResult<T>> {
    return this.requestDecodedMutation<T>(`/migrations/${pathPart(connectionId)}/${pathPart(migrationId)}/apply`, {
      method: "POST",
      body: body,
    });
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
        body: body,
      }
    );
  }

  applyAll(
    connectionId: string,
    body: MigrationApplyRequest = { force_apply: false }
  ): Promise<ApiResult<MigrationApplyAllResult>> {
    return this.requestDecodedMutation<MigrationApplyAllResult>(`/migrations/${pathPart(connectionId)}/apply-all`, {
      method: "POST",
      body: body,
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

  applyReadiness(migration: Migration): { can_apply: boolean; blockers: SchemaChangeNextAction[] } {
    const blockers: SchemaChangeNextAction[] = [];
    const timeline = this.timelineState(migration);

    if (timeline !== "pending_active") {
      blockers.push({
        code: timeline === "applied_active" ? "already_applied" : "not_on_active_path",
        label: timeline === "applied_active" ? "Already applied" : "Not on active path",
        message:
          timeline === "applied_active"
            ? "This migration has already been applied."
            : "Only active-path pending migrations can be applied.",
      });
    }

    if (migration.has_conflict) {
      blockers.push({
        code: "conflict_blocking",
        label: "Resolve conflicts",
        message: "Backend conflict metadata marks this migration as blocked.",
      });
    }

    if (!migration.syntax_valid) {
      blockers.push({
        code: "syntax_invalid",
        label: "Fix SQL syntax",
        message: "The migration SQL must validate before apply.",
      });
    }

    if ((migration.pending_predecessor_count ?? 0) > 0) {
      blockers.push({
        code: "apply_order_blocked",
        label: "Apply predecessors first",
        message: `${migration.pending_predecessor_count} predecessor migration${
          migration.pending_predecessor_count === 1 ? " is" : "s are"
        } still pending.`,
      });
    }

    if (migration.apply_lease_state?.applying) {
      blockers.push({
        code: "apply_lease_active",
        label: "Apply lease active",
        message: "Another migration apply is already running for this connection.",
      });
    }

    if (migration.confirmation_required) {
      blockers.push({
        code: "requires_confirmation",
        label: "Confirmation required",
        message: "The backend requires an explicit confirmation before this migration can apply.",
      });
    }

    if (
      migration.current_schema_epoch != null &&
      migration.client_schema_epoch != null &&
      migration.current_schema_epoch !== migration.client_schema_epoch
    ) {
      blockers.push({
        code: "stale_schema",
        label: "Refresh schema",
        message: "The migration was prepared against an older schema epoch.",
      });
    }

    switch (migration.status) {
      case "applied":
        blockers.push({ code: "already_applied", label: "Already applied" });
        break;
      case "blocked":
      case "dependency-missing":
        blockers.push({ code: "backend_blocked", label: "Backend blocked" });
        break;
      case "needs-review":
        blockers.push({ code: "requires_review", label: "Review required" });
        break;
      case "queued":
      case "applying":
        blockers.push({ code: "apply_queued_or_running", label: "Apply queued or running" });
        break;
      case "refresh-needed":
        blockers.push({ code: "stale_schema", label: "Refresh schema" });
        break;
      case "failed":
        blockers.push({ code: "backend_failed", label: "Backend marked failed" });
        break;
      case "pending":
      case undefined:
        break;
      default:
        blockers.push({ code: "unknown_backend_status", label: "Unknown backend status" });
    }

    return { can_apply: blockers.length === 0, blockers };
  }

  canApply(migration: Migration): boolean {
    return this.applyReadiness(migration).can_apply;
  }

  shouldDisplayInApplyQueue(migration: Migration): boolean {
    return this.canApply(migration);
  }

  migrationFromApplyResult(result: MigrationApplyResult): Migration | null {
    return result.migration ?? result.updated_migration ?? result.migration_record ?? null;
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
