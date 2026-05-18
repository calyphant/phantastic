import type { ApiClient } from "../client";
import type {
  AdminAuditQuery,
  AdminAuditResponse,
  AdminBanRequest,
  AdminBanResponse,
  AdminDiagnosticCheck,
  AdminDiagnosticHealth,
  AdminDiagnosticsFailureKind,
  AdminDiagnosticsOverviewResponse,
  AdminDiagnosticsSingleResponse,
  AdminExtensionsRecalculateRequest,
  AdminExtensionsRecalculateResponse,
  AdminFailureKind,
  AdminRemoveFlagResponse,
  AdminSetFlagRequest,
  AdminSetFlagResponse,
  AdminSetTierRequest,
  AdminSetTierResponse,
  AdminStatsResponse,
  AdminUserDetails,
  AdminUsersQuery,
  AdminUsersResponse,
  AdminValidationResult,
  AdminVerifyResponse,
  ApiFailure,
  DiagnosticStatus,
  DiagnosticsHandshakeReport,
  DiagnosticsHandshakeWarning,
} from "../types";

export type {
  AdminAuditQuery,
  AdminAuditResponse,
  AdminBanRequest,
  AdminBanResponse,
  AdminDiagnosticHealth,
  AdminDiagnosticsFailureKind,
  AdminDiagnosticsOverviewResponse,
  AdminDiagnosticsSingleResponse,
  AdminExtensionsRecalculateRequest,
  AdminExtensionsRecalculateResponse,
  AdminFailureKind,
  AdminRemoveFlagResponse,
  AdminSetFlagRequest,
  AdminSetFlagResponse,
  AdminSetTierRequest,
  AdminSetTierResponse,
  AdminStatsResponse,
  AdminUserDetails,
  AdminUsersQuery,
  AdminUsersResponse,
  AdminValidationResult,
  AdminVerifyResponse,
} from "../types";

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

type ApiQueryParams = Record<
  string,
  string | number | boolean | Array<string | number | boolean> | null | undefined
>;

function apiQueryParams<T extends object>(query: T | undefined): ApiQueryParams | undefined {
  return query as ApiQueryParams | undefined;
}

export class AdminApi {
  constructor(private client: ApiClient) {}

  users(query?: AdminUsersQuery) {
    return this.client.request<AdminUsersResponse>("/admin/users", {
      query: apiQueryParams(query),
    });
  }

  user(id: string) {
    return this.client.request<AdminUserDetails>(`/admin/users/${pathPart(id)}`);
  }

  setTier(id: string, tier: AdminSetTierRequest["tier"]) {
    const body: AdminSetTierRequest = { tier };
    return this.client.request<AdminSetTierResponse>(`/admin/users/${pathPart(id)}/tier`, {
      method: "PATCH",
      body,
    });
  }

  ban(id: string, ban: boolean) {
    const body: AdminBanRequest = { ban };
    return this.client.request<AdminBanResponse>(`/admin/users/${pathPart(id)}/ban`, {
      method: "PATCH",
      body,
    });
  }

  verify(id: string) {
    return this.client.request<AdminVerifyResponse>(`/admin/users/${pathPart(id)}/verify`, {
      method: "PATCH",
    });
  }

  stats() {
    return this.client.request<AdminStatsResponse>("/admin/stats");
  }

  audit(query?: AdminAuditQuery) {
    return this.client.request<AdminAuditResponse>("/admin/audit", {
      query: apiQueryParams(query),
    });
  }

  setFlag(body: AdminSetFlagRequest) {
    return this.client.request<AdminSetFlagResponse>("/admin/flags", { method: "POST", body });
  }

  removeFlag(flagName: string, targetUserId: string) {
    return this.client.request<AdminRemoveFlagResponse>(
      `/admin/flags/${pathPart(flagName)}/${pathPart(targetUserId)}`,
      {
        method: "DELETE",
      }
    );
  }

  recalculateExtensionsCatalogue(body: AdminExtensionsRecalculateRequest = {}) {
    return this.client.request<AdminExtensionsRecalculateResponse>(
      "/admin/extensions/recalculate",
      {
        method: "POST",
        body: {
          force_refresh_external: body.force_refresh_external ?? false,
        },
        expectedStatuses: [200],
        successLevelByStatus: { 200: "success" },
      }
    );
  }

  diagnosticsOverview() {
    return this.client.request<AdminDiagnosticsOverviewResponse>("/admin/diagnostics", {
      method: "GET",
      expectedStatuses: [200],
      successLevelByStatus: { 200: "success" },
    });
  }

  diagnosticsCheck(checkId: string) {
    return this.client.request<AdminDiagnosticsSingleResponse>(
      `/admin/diagnostics/${pathPart(checkId)}`,
      {
        method: "GET",
        expectedStatuses: [200],
        successLevelByStatus: { 200: "success" },
      }
    );
  }

  validateDiagnosticsCheckId(checkId: string): AdminValidationResult {
    const errors: string[] = [];
    if (!checkId.trim()) {
      errors.push("check_id is required.");
    }
    if (checkId.length > 120) {
      errors.push("check_id must be 120 characters or fewer.");
    }
    if (!/^[a-z0-9_-]+$/i.test(checkId)) {
      errors.push("check_id must contain only letters, numbers, underscores, or hyphens.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyDiagnosticStatus(status: DiagnosticStatus): AdminDiagnosticHealth {
    if (status === "error") return "failing";
    if (status === "warning") return "degraded";
    return "healthy";
  }

  classifyDiagnosticsFailure(failure: ApiFailure): AdminDiagnosticsFailureKind {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 403) return "insufficient_privileges";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";
    return "unknown";
  }

  validateDiagnosticsOverviewHandshake(
    payload: unknown,
    headers?: Headers
  ): DiagnosticsHandshakeReport {
    const warnings: DiagnosticsHandshakeWarning[] = [];
    const body = payload as Partial<AdminDiagnosticsOverviewResponse>;

    this.validateContentType(headers, warnings, "$headers.content-type");

    if (typeof body.generated_at !== "string") {
      warnings.push({
        code: "missing_generated_at",
        message: "generated_at should be an ISO8601 string.",
        path: "generated_at",
      });
    } else if (Number.isNaN(Date.parse(body.generated_at))) {
      warnings.push({
        code: "invalid_generated_at",
        message: "generated_at must be parseable as ISO8601.",
        path: "generated_at",
      });
    }

    if (typeof body.overall_status !== "string") {
      warnings.push({
        code: "missing_overall_status",
        message: "overall_status is required.",
        path: "overall_status",
      });
    } else if (!this.isValidDiagnosticStatus(body.overall_status)) {
      warnings.push({
        code: "invalid_overall_status",
        message: "overall_status must be one of success/info/warning/error.",
        path: "overall_status",
      });
    }

    if (!Array.isArray(body.checks)) {
      warnings.push({
        code: "checks_not_array",
        message: "checks should be an array of diagnostic checks.",
        path: "checks",
      });
    } else {
      body.checks.forEach((check, index) => {
        this.validateDiagnosticCheckHandshake(check, warnings, `checks[${index}]`);
      });
    }

    return { valid: warnings.length === 0, warnings };
  }

  validateDiagnosticsSingleHandshake(
    payload: unknown,
    headers?: Headers
  ): DiagnosticsHandshakeReport {
    const warnings: DiagnosticsHandshakeWarning[] = [];
    this.validateContentType(headers, warnings, "$headers.content-type");
    this.validateDiagnosticCheckHandshake(
      payload as Partial<AdminDiagnosticsSingleResponse>,
      warnings,
      "$"
    );
    return { valid: warnings.length === 0, warnings };
  }

  validateUsersQuery(query?: AdminUsersQuery): AdminValidationResult {
    const errors: string[] = [];
    if (!query) return { valid: true, errors };
    if (query.limit != null && (query.limit < 1 || query.limit > 200)) {
      errors.push("limit must be between 1 and 200.");
    }
    if (query.offset != null && query.offset < 0) {
      errors.push("offset must be zero or greater.");
    }
    if (query.search != null && query.search.length > 200) {
      errors.push("search must be 200 characters or fewer.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateAuditQuery(query?: AdminAuditQuery): AdminValidationResult {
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

  validateFlagInput(body: AdminSetFlagRequest): AdminValidationResult {
    const errors: string[] = [];
    if (!body.flag_name.trim()) errors.push("flag_name is required.");
    if (!body.user_id.trim()) errors.push("user_id is required.");
    if (body.ttl_days != null && body.ttl_days <= 0) {
      errors.push("ttl_days must be greater than 0 when provided.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): AdminFailureKind {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 403) return "insufficient_privileges";
    if (failure.error.code.toUpperCase() === "CANNOT_BAN_SUPERADMIN") {
      return "cannot_ban_superadmin";
    }
    if (failure.meta.status === 422 || failure.meta.status === 400) {
      const message =
        `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
      if (message.includes("cannot ban a superadmin")) return "cannot_ban_superadmin";
      return "validation_error";
    }
    return "unknown";
  }

  private isValidDiagnosticStatus(status: string): status is DiagnosticStatus {
    return status === "success" || status === "info" || status === "warning" || status === "error";
  }

  private validateContentType(
    headers: Headers | undefined,
    warnings: DiagnosticsHandshakeWarning[],
    path: string
  ) {
    const contentType = headers?.get("content-type")?.toLowerCase();
    if (!contentType) {
      warnings.push({
        code: "missing_content_type_header",
        message: "content-type header should be present.",
        path,
      });
      return;
    }
    if (!contentType.includes("application/json")) {
      warnings.push({
        code: "content_type_mismatch",
        message: "content-type should include application/json.",
        path,
      });
    }
  }

  private validateDiagnosticCheckHandshake(
    check: Partial<AdminDiagnosticCheck> | null | undefined,
    warnings: DiagnosticsHandshakeWarning[],
    path: string
  ) {
    if (!check || typeof check !== "object") {
      warnings.push({
        code: "invalid_check_id",
        message: "check payload should be an object.",
        path,
      });
      return;
    }

    if (typeof check.check_id !== "string" || !check.check_id.trim()) {
      warnings.push({
        code: "invalid_check_id",
        message: "check_id is required and must be a non-empty string.",
        path: `${path}.check_id`,
      });
    }

    if (typeof check.status !== "string" || !this.isValidDiagnosticStatus(check.status)) {
      warnings.push({
        code: "invalid_check_status",
        message: "status must be one of success/info/warning/error.",
        path: `${path}.status`,
      });
    }

    if (typeof check.message !== "string") {
      warnings.push({
        code: "invalid_check_message",
        message: "message must be a string.",
        path: `${path}.message`,
      });
    }

    if (
      typeof check.duration_ms !== "number" ||
      !Number.isFinite(check.duration_ms) ||
      check.duration_ms < 0
    ) {
      warnings.push({
        code: "invalid_check_duration",
        message: "duration_ms must be a finite number >= 0.",
        path: `${path}.duration_ms`,
      });
    }

    if (check.details == null) {
      warnings.push({
        code: "missing_check_details",
        message: "details should be present even when empty.",
        path: `${path}.details`,
      });
      return;
    }

    if (typeof check.details !== "object" || Array.isArray(check.details)) {
      warnings.push({
        code: "non_object_check_details",
        message: "details should be a JSON object.",
        path: `${path}.details`,
      });
    }
  }
}
