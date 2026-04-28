import type { ApiClient } from "../client";
import type {
  AdminDiagnosticCheck,
  AdminDiagnosticsFailureKind,
  AdminDiagnosticsOverviewResponse,
  AdminDiagnosticsSingleResponse,
  AdminExtensionsRecalculateRequest,
  AdminExtensionsRecalculateResponse,
  ApiFailure,
  DiagnosticStatus,
  DiagnosticsHandshakeReport,
  DiagnosticsHandshakeWarning,
  Tier,
} from "../types";

export class AdminApi {
  constructor(private client: ApiClient) {}

  users(query?: {
    search?: string;
    tier?: Tier;
    is_active?: boolean;
    limit?: number;
    offset?: number;
  }) {
    return this.client.request<{
      users: Array<{
        id: string;
        email: string;
        full_name: string | null;
        tier: Tier;
        is_active: boolean;
        is_verified: boolean;
        is_superadmin: boolean;
        created_at: string;
      }>;
      total: number;
      limit: number;
      offset: number;
    }>("/admin/users", { query });
  }

  user(id: string) {
    return this.client.request<{
      id: string;
      email: string;
      full_name: string | null;
      tier: Tier;
      is_active: boolean;
      is_verified: boolean;
      is_superadmin: boolean;
      created_at: string;
      preferences: Record<string, unknown>;
    }>(`/admin/users/${id}`);
  }

  setTier(id: string, tier: Tier) {
    return this.client.request<{ tier: Tier }>(`/admin/users/${id}/tier`, {
      method: "PATCH",
      body: { tier },
    });
  }

  ban(id: string, ban: boolean) {
    return this.client.request<{ banned: boolean }>(`/admin/users/${id}/ban`, {
      method: "PATCH",
      body: { ban },
    });
  }

  verify(id: string) {
    return this.client.request<{ verified: boolean }>(`/admin/users/${id}/verify`, {
      method: "PATCH",
    });
  }

  stats() {
    return this.client.request<{
      users: {
        total: number;
        new_last_30_days: number;
        by_tier: Partial<Record<Tier, number>>;
      };
      connections: number;
      backups: number;
      migrations_applied: number;
    }>("/admin/stats");
  }

  audit(query?: { filter_user_id?: string; action?: string; limit?: number; offset?: number }) {
    return this.client.request<{
      logs: Array<{
        id: string;
        user_id: string;
        action: string;
        resource_type: string;
        resource_id: string;
        diff: { before: Record<string, unknown>; after: Record<string, unknown> };
        ip_address: string;
        created_at: string;
      }>;
    }>("/admin/audit", { query });
  }

  setFlag(body: { flag_name: string; user_id: string; enabled: boolean; ttl_days?: number }) {
    return this.client.request<{
      set: boolean;
      flag: string;
      user_id: string;
      enabled: boolean;
    }>("/admin/flags", { method: "POST", body });
  }

  removeFlag(flagName: string, targetUserId: string) {
    return this.client.request<{ removed: true }>(`/admin/flags/${flagName}/${targetUserId}`, {
      method: "DELETE",
    });
  }

  recalculateExtensionsCatalogue(body: AdminExtensionsRecalculateRequest = {}) {
    return this.client.request<AdminExtensionsRecalculateResponse>("/admin/extensions/recalculate", {
      method: "POST",
      body: {
        force_refresh_external: body.force_refresh_external ?? false,
      },
      expectedStatuses: [200],
      successLevelByStatus: { 200: "success" },
    });
  }

  diagnosticsOverview() {
    return this.client.request<AdminDiagnosticsOverviewResponse>("/admin/diagnostics", {
      method: "GET",
      expectedStatuses: [200],
      successLevelByStatus: { 200: "success" },
    });
  }

  diagnosticsCheck(checkId: string) {
    return this.client.request<AdminDiagnosticsSingleResponse>(`/admin/diagnostics/${checkId}`, {
      method: "GET",
      expectedStatuses: [200],
      successLevelByStatus: { 200: "success" },
    });
  }

  validateDiagnosticsCheckId(checkId: string): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!checkId.trim()) {
      errors.push("check_id is required.");
    }
    if (checkId.length > 120) {
      errors.push("check_id must be 120 characters or fewer.");
    }
    if (!/^[a-z0-9_\-]+$/i.test(checkId)) {
      errors.push("check_id must contain only letters, numbers, underscores, or hyphens.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyDiagnosticStatus(status: DiagnosticStatus): "healthy" | "degraded" | "failing" {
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

  validateUsersQuery(query?: {
    search?: string;
    limit?: number;
    offset?: number;
  }): { valid: boolean; errors: string[] } {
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

  validateAuditQuery(query?: {
    filter_user_id?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }): { valid: boolean; errors: string[] } {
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

  validateFlagInput(body: {
    flag_name: string;
    user_id: string;
    enabled: boolean;
    ttl_days?: number;
  }): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!body.flag_name.trim()) errors.push("flag_name is required.");
    if (!body.user_id.trim()) errors.push("user_id is required.");
    if (body.ttl_days != null && body.ttl_days <= 0) {
      errors.push("ttl_days must be greater than 0 when provided.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: { meta: { status: number }; error: { error: string; detail?: unknown } }
  ):
    | "validation_error"
    | "not_found"
    | "insufficient_privileges"
    | "cannot_ban_superadmin"
    | "unknown" {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 403) return "insufficient_privileges";
    if (failure.meta.status === 422 || failure.meta.status === 400) {
      const message = `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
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

    if (typeof check.duration_ms !== "number" || !Number.isFinite(check.duration_ms) || check.duration_ms < 0) {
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
