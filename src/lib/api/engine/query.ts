import type { ApiClient } from "../client";
import type { ApiResult, QueryExecutionResult, QueryHistoryItem, SavedQuery } from "../types";

export class QueryApi {
  constructor(private client: ApiClient) {}

  execute(
    connectionId: string,
    body: { sql: string; requested_limit?: number }
  ): Promise<ApiResult<QueryExecutionResult>> {
    return this.client.request(`/query/${connectionId}/execute`, { method: "POST", body });
  }

  stream(connectionId: string, body: { sql: string; chunk_size?: number }): Promise<Response> {
    return this.client.requestRaw(`/query/${connectionId}/stream`, { method: "POST", body });
  }

  cancel(
    connectionId: string,
    pid: number
  ): Promise<ApiResult<{ cancelled: boolean; pid: number; message: string }>> {
    return this.client.request(`/query/${connectionId}/cancel`, { method: "POST", body: { pid } });
  }

  explain(
    connectionId: string,
    body: { sql: string; analyze?: boolean; buffers?: boolean }
  ): Promise<ApiResult<{ plan: unknown[]; text_plan: string; analyzed: boolean }>> {
    return this.client.request(`/query/${connectionId}/explain`, { method: "POST", body });
  }

  describe(
    connectionId: string,
    sql: string
  ): Promise<
    ApiResult<{
      columns: Array<{
        name: string;
        pg_type: string;
        kind: "numeric" | "temporal" | "categorical";
        nullable: boolean;
      }>;
    }>
  > {
    return this.client.request(`/query/${connectionId}/describe`, {
      method: "POST",
      body: { sql },
    });
  }

  history(
    connectionId: string,
    query?: { limit?: number; offset?: number }
  ): Promise<ApiResult<{ history: QueryHistoryItem[] }>> {
    return this.client.request(`/query/${connectionId}/history`, { query });
  }

  clearHistory(connectionId: string): Promise<ApiResult<void>> {
    return this.client.request(`/query/${connectionId}/history`, {
      method: "DELETE",
      responseType: "void",
    });
  }

  saved(connectionId: string): Promise<ApiResult<{ saved: SavedQuery[] }>> {
    return this.client.request(`/query/${connectionId}/saved`);
  }

  save(
    connectionId: string,
    body: { name: string; sql: string; description?: string; tags?: string[]; is_public?: boolean }
  ): Promise<ApiResult<{ id: string; name: string; workspace_id: string }>> {
    return this.client.request(`/query/${connectionId}/saved`, { method: "POST", body });
  }

  deleteSaved(connectionId: string, queryId: string): Promise<ApiResult<void>> {
    return this.client.request(`/query/${connectionId}/saved/${queryId}`, {
      method: "DELETE",
      responseType: "void",
    });
  }
}
