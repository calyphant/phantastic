import type { ApiClient } from "../client";
import type { ApiResult, Connection, ConnectionCapabilities, PaginatedResponse } from "../types";

export class ConnectionApi {
  constructor(private client: ApiClient) {}

  test(url: string): Promise<
    ApiResult<{
      success: boolean;
      host?: string;
      port?: number;
      database?: string;
      pg_version?: string;
      pg_version_num?: number;
      cloud_provider?: string;
      capabilities?: ConnectionCapabilities;
      was_sleeping?: boolean;
      error: string | null;
    }>
  > {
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
        code: "HTTP_ERROR",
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
    return this.client.request("/connections", { method: "POST", body: input });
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
}
