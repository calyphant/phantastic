import type { ApiClient } from "../client";
import { readSseStream } from "../ai/stream";
import type {
  ApiError,
  ApiFailure,
  ApiResult,
  QueryExecutionResult,
  QueryHistoryItem,
  SavedQuery,
  SseChunkEvent,
} from "../types";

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

export interface QueryHistoryQuery {
  limit?: number;
  offset?: number;
}

export interface SaveQueryInput {
  name: string;
  sql: string;
  description?: string;
  tags?: string[];
  is_public?: boolean;
}

export interface QueryValidationResult {
  valid: boolean;
  errors: string[];
}

export interface QueryStreamOptions {
  signal?: AbortSignal;
  headers?: HeadersInit;
}

export interface QueryStreamSuccess {
  ok: true;
  stream: AsyncGenerator<SseChunkEvent>;
  response: Response;
}

export type QueryStreamResult = QueryStreamSuccess | ApiFailure;

export class QueryApi {
  constructor(private client: ApiClient) {}

  execute(connectionId: string, body: ExecuteSqlRequest): Promise<ApiResult<QueryExecutionResult>> {
    return this.client.request(`/query/${connectionId}/execute`, { method: "POST", body });
  }

  async executeStrict(
    connectionId: string,
    body: ExecuteSqlRequest
  ): Promise<ApiResult<QueryExecutionResult>> {
    const result = await this.execute(connectionId, body);
    if (!result.ok) return result;
    if (!result.data.error) return result;

    return {
      ok: false,
      level: "error",
      error: {
        error: result.data.error,
        code: "QUERY_EXECUTION_ERROR",
        detail: {
          truncated: result.data.truncated,
          duration_ms: result.data.duration_ms,
        },
      },
      meta: result.meta,
    };
  }

  stream(connectionId: string, body: StreamSqlRequest): Promise<Response> {
    return this.client.requestRaw(`/query/${connectionId}/stream`, { method: "POST", body });
  }

  async streamEvents(
    connectionId: string,
    body: StreamSqlRequest,
    options: QueryStreamOptions = {}
  ): Promise<QueryStreamResult> {
    const response = await this.client.requestRaw(`/query/${connectionId}/stream`, {
      method: "POST",
      body,
      signal: options.signal,
      headers: options.headers,
    });

    const meta = {
      status: response.status,
      requestId: response.headers.get("X-Request-ID") ?? undefined,
      processTimeMs: response.headers.get("X-Process-Time") ?? undefined,
      contentType: response.headers.get("content-type"),
      headers: response.headers,
    };

    if (!response.ok) {
      return {
        ok: false,
        level: "error",
        error: await this.parseApiError(response),
        meta,
      };
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/event-stream")) {
      return {
        ok: false,
        level: "error",
        error: {
          error: `Expected SSE response, received '${contentType || "unknown"}'.`,
          code: "HTTP_ERROR",
        },
        meta,
      };
    }

    if (!response.body) {
      return {
        ok: false,
        level: "error",
        error: {
          error: "Expected stream body but received an empty response body.",
          code: "HTTP_ERROR",
        },
        meta,
      };
    }

    return {
      ok: true,
      stream: readSseStream(response.body),
      response,
    };
  }

  cancel(
    connectionId: string,
    pid: number
  ): Promise<ApiResult<{ cancelled: boolean; pid: number; message: string }>> {
    return this.client.request(`/query/${connectionId}/cancel`, { method: "POST", body: { pid } });
  }

  async explain(
    connectionId: string,
    body: ExplainSqlRequest
  ): Promise<
    ApiResult<{ plan: Array<Record<string, unknown>>; text_plan: string; analyzed: boolean }>
  > {
    const result = await this.client.request<{
      plan: Array<Record<string, unknown>>;
      text_plan: string;
      analyzed: boolean;
    }>(`/query/${connectionId}/explain`, { method: "POST", body });

    if (result.ok) return result;

    const detail = this.extractDetailMessage(result.error.detail);
    const fallback = result.error.error ?? detail ?? "EXPLAIN failed.";

    if (result.meta.status === 400) {
      return {
        ...result,
        error: {
          ...result.error,
          error: detail
            ? `Your SQL has an issue: ${detail}`
            : "Your SQL has an issue. Check it and try again.",
        },
      };
    }

    if (result.meta.status === 503) {
      return {
        ...result,
        error: {
          ...result.error,
          error: detail
            ? `Explain service is down right now: ${detail}`
            : "Explain service is down right now. Please try again soon.",
        },
      };
    }

    if (result.meta.status === 401 || result.meta.status === 403 || result.meta.status === 422) {
      return {
        ...result,
        error: {
          ...result.error,
          error: detail ?? fallback,
        },
      };
    }

    return {
      ...result,
      error: {
        ...result.error,
        error: detail ?? fallback,
      },
    };
  }

  describe(connectionId: string, sql: string): Promise<ApiResult<DescribeSqlResponse>> {
    return this.client.request(`/query/${connectionId}/describe`, {
      method: "POST",
      body: { sql },
    });
  }

  history(
    connectionId: string,
    query?: QueryHistoryQuery
  ): Promise<ApiResult<{ history: QueryHistoryItem[] }>> {
    return this.client.request(`/query/${connectionId}/history`, {
      query: this.normalizeHistoryQuery(query) as
        | Record<
            string,
            string | number | boolean | Array<string | number | boolean> | null | undefined
          >
        | undefined,
    });
  }

  clearHistory(connectionId: string): Promise<ApiResult<void>> {
    return this.client.request(`/query/${connectionId}/history`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  saved(connectionId: string): Promise<ApiResult<{ saved: SavedQuery[] }>> {
    return this.client.request(`/query/${connectionId}/saved`);
  }

  save(
    connectionId: string,
    body: SaveQueryInput
  ): Promise<ApiResult<{ id: string; name: string; workspace_id: string }>> {
    return this.client.request(`/query/${connectionId}/saved`, {
      method: "POST",
      body,
      expectedStatuses: [201],
    });
  }

  deleteSaved(connectionId: string, queryId: string): Promise<ApiResult<void>> {
    return this.client.request(`/query/${connectionId}/saved/${queryId}`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  validateHistoryQuery(query?: QueryHistoryQuery): QueryValidationResult {
    const errors: string[] = [];
    if (!query) return { valid: true, errors };
    if (query.limit != null && (query.limit < 1 || query.limit > 200)) {
      errors.push("limit must be between 1 and 200.");
    }
    if (query.offset != null && query.offset < 0) {
      errors.push("offset must be zero or greater.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateCancelPid(pid: number): QueryValidationResult {
    const valid = Number.isInteger(pid) && pid > 0;
    return {
      valid,
      errors: valid ? [] : ["pid must be a positive integer."],
    };
  }

  validateExplainInput(input: ExplainSqlRequest): QueryValidationResult {
    const errors: string[] = [];
    if (input.buffers && !input.analyze) {
      errors.push("buffers is only meaningful when analyze is true.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyExecutionResult(result: QueryExecutionResult): "success" | "warning" | "error" {
    if (result.error) return "error";
    if (result.truncated) return "warning";
    return "success";
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "query_execution_failed"
    | "timeout"
    | "insufficient_privileges"
    | "unauthenticated"
    | "rate_limited"
    | "unavailable"
    | "validation_error"
    | "not_found"
    | "unknown" {
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 401) return "unauthenticated";
    if (failure.meta.status === 403) return "insufficient_privileges";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "unavailable";
    if (failure.meta.status === 422) return "validation_error";

    const errorCode = failure.error.code.toUpperCase();
    if (errorCode === "INSUFFICIENT_PRIVILEGES") return "insufficient_privileges";
    if (errorCode === "UNAUTHENTICATED") return "unauthenticated";
    if (errorCode === "RATE_LIMITED") return "rate_limited";
    if (errorCode === "DATABASE_UNREACHABLE") return "unavailable";

    const message =
      `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
    if (message.includes("timeout") || message.includes("timed out")) return "timeout";
    if (failure.meta.status === 400 || failure.meta.status === 500) return "query_execution_failed";
    return "unknown";
  }

  private extractDetailMessage(detail: unknown): string | undefined {
    if (typeof detail === "string" && detail.trim()) return detail.trim();

    if (detail && typeof detail === "object" && "detail" in detail) {
      const nested = (detail as { detail?: unknown }).detail;
      if (typeof nested === "string" && nested.trim()) return nested.trim();
    }

    return undefined;
  }

  private normalizeHistoryQuery(query?: QueryHistoryQuery): QueryHistoryQuery | undefined {
    if (!query) return undefined;
    const normalized: QueryHistoryQuery = { ...query };
    if (normalized.limit != null) normalized.limit = Math.min(Math.max(normalized.limit, 1), 200);
    if (normalized.offset != null) normalized.offset = Math.max(normalized.offset, 0);
    return normalized;
  }

  private async parseApiError(response: Response): Promise<ApiError> {
    const bodyText = await response.text().catch(() => "");
    if (bodyText.trim()) {
      try {
        const parsed = JSON.parse(bodyText) as unknown;
        if (this.isApiErrorShape(parsed)) {
          return parsed;
        }
        if (parsed && typeof parsed === "object") {
          const payload = parsed as Record<string, unknown>;
          return {
            error: this.extractErrorMessage(payload) ?? bodyText.trim(),
            code: typeof payload.code === "string" ? payload.code : "HTTP_ERROR",
            detail: parsed,
          };
        }
        return {
          error: typeof parsed === "string" ? parsed : bodyText.trim(),
          code: "HTTP_ERROR",
          detail: typeof parsed === "string" ? undefined : parsed,
        };
      } catch {
        return { error: bodyText.trim(), code: "HTTP_ERROR" };
      }
    }

    return { error: response.statusText || "Request failed", code: "HTTP_ERROR" };
  }

  private isApiErrorShape(value: unknown): value is ApiError {
    if (!value || typeof value !== "object") return false;
    const candidate = value as Partial<ApiError>;
    return typeof candidate.error === "string" && typeof candidate.code === "string";
  }

  private extractErrorMessage(payload: Record<string, unknown>): string | undefined {
    if (typeof payload.error === "string" && payload.error.trim()) return payload.error;
    if (typeof payload.message === "string" && payload.message.trim()) return payload.message;
    if (typeof payload.detail === "string" && payload.detail.trim()) return payload.detail;
    return undefined;
  }
}
