import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  Connection,
  ConnectionTestResult,
  PaginatedResponse,
} from "../types";

export class ConnectionApi {
  constructor(private client: ApiClient) {}

  test(url: string): Promise<ApiResult<ConnectionTestResult>> {
    return this.client.request("/connections/test", { method: "POST", body: { url } });
  }

  async testStrict(url: string) {
    const result = await this.test(url);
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

  create(input: {
    url: string;
    name: string;
    keep_alive_enabled?: boolean;
    keep_alive_interval_seconds?: number;
  }): Promise<ApiResult<Connection>> {
    return this.client.request("/connections", {
      method: "POST",
      body: input,
      expectedStatuses: [201],
    });
  }

  list(params?: {
    limit?: number;
    offset?: number;
  }): Promise<ApiResult<PaginatedResponse<Connection>>> {
    return this.client.request("/connections", { query: params });
  }

  get(connectionId: string): Promise<ApiResult<Connection>> {
    return this.client.request(`/connections/${connectionId}`);
  }

  update(
    connectionId: string,
    input: { name?: string; keep_alive_enabled?: boolean; keep_alive_interval_seconds?: number }
  ): Promise<ApiResult<Connection>> {
    return this.client.request(`/connections/${connectionId}`, { method: "PATCH", body: input });
  }

  delete(connectionId: string): Promise<ApiResult<void>> {
    return this.client.request(`/connections/${connectionId}`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  ping(connectionId: string): Promise<ApiResult<{ success: boolean; message: string }>> {
    return this.client.request(`/connections/${connectionId}/ping`, { method: "POST" });
  }

  heartbeat(connectionId: string): Promise<ApiResult<{ status: "acknowledged" }>> {
    return this.client.request(`/connections/${connectionId}/heartbeat`, {
      method: "POST",
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  refresh(connectionId: string): Promise<ApiResult<Connection>> {
    return this.client.request(`/connections/${connectionId}/refresh`, { method: "POST" });
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "not_found"
    | "keep_alive_forbidden"
    | "connection_conflict"
    | "invalid_connection_url"
    | "connection_test_failed"
    | "validation_error"
    | "unknown" {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 403) return "keep_alive_forbidden";
    if (failure.meta.status === 409) return "connection_conflict";

    if (failure.meta.status === 422) {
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
}
