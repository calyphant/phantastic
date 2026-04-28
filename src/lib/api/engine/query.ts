import type { ApiClient } from "../client";
import type { ApiResult, QueryExecutionResult, QueryHistoryItem, SavedQuery } from "../types";

export interface ExecuteSqlRequest {
  sql: string;
  requested_limit?: number;
}

export interface StreamSqlRequest {
  sql: string;
  chunk_size?: number;
}

export interface ExplainSqlRequest {
  sql: string;
  analyze?: boolean;
  buffers?: boolean;
}

export interface DescribeSqlResponse {
  columns: Array<{
    name: string;
    pg_type: string;
    kind: "numeric" | "temporal" | "categorical";
    nullable: boolean;
  }>;
}

export class QueryApi {
  constructor(private client: ApiClient) {}

  execute(connectionId: string, body: ExecuteSqlRequest): Promise<ApiResult<QueryExecutionResult>> {
    return this.client.request(`/query/${connectionId}/execute`, { method: "POST", body });
  }

  async executeStrict(connectionId: string, body: ExecuteSqlRequest): Promise<ApiResult<QueryExecutionResult>> {
    const result = await this.execute(connectionId, body);
    if (!result.ok) return result;
    if (!result.data.error) return result;

    return {
      ok: false,
      level: "error",
      error: {
        error: result.data.error,
        code: "HTTP_ERROR",
      },
      meta: result.meta,
    };
  }

  stream(connectionId: string, body: StreamSqlRequest): Promise<Response> {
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
    body: ExplainSqlRequest
  ): Promise<
    ApiResult<{ plan: Array<Record<string, unknown>>; text_plan: string; analyzed: boolean }>
  > {
    return this.client.request(`/query/${connectionId}/explain`, { method: "POST", body });
  }

  describe(connectionId: string, sql: string): Promise<ApiResult<DescribeSqlResponse>> {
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
