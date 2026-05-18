import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  Connection,
  ConnectionCreateRequest,
  ConnectionFailureKind,
  ConnectionHeartbeatResponse,
  ConnectionListQuery,
  ConnectionPingResponse,
  ConnectionTestRequest,
  ConnectionTestResult,
  ConnectionUpdateRequest,
  ConnectionValidationResult,
  PaginatedResponse,
} from "../types";

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

function normalizeListQuery(params?: ConnectionListQuery): ConnectionListQuery | undefined {
  if (!params) return undefined;
  const normalized: ConnectionListQuery = { ...params };
  if (normalized.limit != null) normalized.limit = Math.min(Math.max(normalized.limit, 1), 500);
  if (normalized.offset != null) normalized.offset = Math.max(normalized.offset, 0);
  return normalized;
}

export class ConnectionApi {
  constructor(private client: ApiClient) {}

  test(input: string | ConnectionTestRequest): Promise<ApiResult<ConnectionTestResult>> {
    const body: ConnectionTestRequest = typeof input === "string" ? { url: input } : input;
    return this.client.request("/connections/test", { method: "POST", body });
  }

  async testStrict(input: string | ConnectionTestRequest) {
    const result = await this.test(input);
    if (!result.ok) return result;
    if (result.data.success) return result;

    return {
      ok: false as const,
      level: "error" as const,
      error: {
        error: result.data.error ?? "Connection test failed.",
        code: "CONNECTION_TEST_FAILED",
        detail: {
          cloud_provider: result.data.cloud_provider ?? null,
          was_sleeping: result.data.was_sleeping ?? false,
        },
      },
      meta: result.meta,
    };
  }

  create(input: ConnectionCreateRequest): Promise<ApiResult<Connection>> {
    return this.client.request("/connections", {
      method: "POST",
      body: input,
      expectedStatuses: [201],
    });
  }

  list(params?: ConnectionListQuery): Promise<ApiResult<PaginatedResponse<Connection>>> {
    return this.client.request("/connections", {
      query: normalizeListQuery(params) as
        | Record<
            string,
            string | number | boolean | Array<string | number | boolean> | null | undefined
          >
        | undefined,
    });
  }

  get(connectionId: string): Promise<ApiResult<Connection>> {
    return this.client.request(`/connections/${pathPart(connectionId)}`);
  }

  update(connectionId: string, input: ConnectionUpdateRequest): Promise<ApiResult<Connection>> {
    return this.client.request(`/connections/${pathPart(connectionId)}`, {
      method: "PATCH",
      body: input,
    });
  }

  delete(connectionId: string): Promise<ApiResult<void>> {
    return this.client.request(`/connections/${pathPart(connectionId)}`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  ping(connectionId: string): Promise<ApiResult<ConnectionPingResponse>> {
    return this.client.request(`/connections/${pathPart(connectionId)}/ping`, { method: "POST" });
  }

  heartbeat(connectionId: string): Promise<ApiResult<ConnectionHeartbeatResponse>> {
    return this.client.request(`/connections/${pathPart(connectionId)}/heartbeat`, {
      method: "POST",
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  refresh(connectionId: string): Promise<ApiResult<Connection>> {
    return this.client.request(`/connections/${pathPart(connectionId)}/refresh`, {
      method: "POST",
    });
  }

  validateCreateInput(input: ConnectionCreateRequest): ConnectionValidationResult {
    const errors = this.validateConnectionUrl(input.url).errors;
    if (!input.name.trim()) errors.push("name is required.");
    this.appendKeepAliveErrors(input, errors);
    return { valid: errors.length === 0, errors };
  }

  validateUpdateInput(input: ConnectionUpdateRequest): ConnectionValidationResult {
    const errors: string[] = [];
    if (input.name != null && !input.name.trim()) errors.push("name cannot be empty.");
    this.appendKeepAliveErrors(input, errors);
    return { valid: errors.length === 0, errors };
  }

  validateConnectionUrl(url: string): ConnectionValidationResult {
    const errors: string[] = [];
    if (!url.trim()) {
      errors.push("url is required.");
    } else if (!/^postgres(?:ql)?:\/\//i.test(url)) {
      errors.push("url must start with postgres:// or postgresql://.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): ConnectionFailureKind {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 403) return "keep_alive_forbidden";
    if (failure.meta.status === 409) return "connection_conflict";
    if (failure.meta.status === 429) return "rate_limited";

    if (failure.meta.status === 400 || failure.meta.status === 422) {
      const msg =
        `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
      if (msg.includes("url")) return "invalid_connection_url";
      if (msg.includes("credential") || msg.includes("unreachable") || msg.includes("connection")) {
        return "connection_test_failed";
      }
      return "validation_error";
    }

    return "unknown";
  }

  classifyTestResult(result: ConnectionTestResult): "success" | "warning" | "error" {
    if (!result.success) return "error";
    const privilegeWarnings = result.capabilities?.privileges?.privilege_warnings?.length ?? 0;
    if (result.was_sleeping || privilegeWarnings > 0) return "warning";
    return "success";
  }

  private appendKeepAliveErrors(
    input: Pick<ConnectionCreateRequest, "keep_alive_interval_seconds">,
    errors: string[]
  ) {
    const interval = input.keep_alive_interval_seconds;
    if (interval == null) return;
    if (!Number.isInteger(interval) || interval < 30 || interval > 86_400) {
      errors.push("keep_alive_interval_seconds must be an integer between 30 and 86400.");
    }
  }
}
