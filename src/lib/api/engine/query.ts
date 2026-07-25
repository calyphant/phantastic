import type { ApiClient } from "../client";
import { detailText } from "../errors";
import type {
  ApiFailure,
  ApiResult,
  QueryCancelRequest,
  QueryCancelResponse,
  QueryDescribeRequest,
  QueryDescribeResponse,
  QueryExecuteRequest,
  QueryExecutionResult,
  QueryExplainAiRequest,
  QueryExplainAiResponse,
  QueryExplainEligibility,
  QueryExplainRequest,
  QueryExplainResponse,
  QueryFailureType,
  QueryHistoryParams,
  QueryHistoryResponse,
  QuerySaveRequest,
  QuerySaveResponse,
  QuerySavedResponse,
  QueryStreamEvent,
  QueryStreamRequest,
  QueryStreamResult,
  ValidationResult,
} from "../types";

const QUERY_BASE = "/query";
const MAX_SQL_LENGTH = 100_000;
const MAX_AI_SQL_LENGTH = 15_000;
const MAX_SAVE_DESCRIPTION_LENGTH = 2_000;
const MAX_SAVE_TAGS = 20;
const EXPLAINABLE_SQL_PATTERN = /^(select|with|insert|update|delete|merge|values)\b/i;
const WRITE_SQL_PATTERN =
  /^(insert|update|delete|merge|truncate|drop|alter|create|grant|revoke)\b/i;

export class QueryApi {
  constructor(private readonly client: ApiClient) {}

  execute(
    connectionId: string,
    body: QueryExecuteRequest,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<QueryExecutionResult>> {
    const validation = validateSqlRequest(body.sql, MAX_SQL_LENGTH);
    if (!validation.valid)
      return Promise.resolve(validationFailure<QueryExecutionResult>(validation.errors));

    return this.client.request<QueryExecutionResult>(`${QUERY_BASE}/${connectionId}/execute`, {
      method: "POST",
      body,
      token,
      auth: true,
      signal,
    });
  }

  async streamEvents(
    connectionId: string,
    body: QueryStreamRequest,
    options: { token?: string | null; signal?: AbortSignal } = {}
  ): Promise<QueryStreamResult> {
    const validation = validateSqlRequest(body.sql, MAX_SQL_LENGTH);
    if (!validation.valid) return validationStreamFailure(validation.errors);

    const headers = new Headers({ "Content-Type": "application/json" });
    const token = options.token ?? this.client.accessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);

    const response = await fetch(this.client.url(`${QUERY_BASE}/${connectionId}/stream`), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: options.signal,
    });

    const meta = {
      status: response.status,
      headers: response.headers,
      contentType: response.headers.get("content-type") ?? "",
    };

    if (response.status !== 200 || !response.body) {
      return {
        ok: false,
        error: {
          error: response.status === 422 ? "Please check the submitted fields." : "Stream failed.",
          detail: null,
          status: response.status,
        },
        meta,
      };
    }

    return { ok: true, stream: parseQueryEventStream(response.body), meta };
  }

  cancel(
    connectionId: string,
    pid: number,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<QueryCancelResponse>> {
    return this.client.request<QueryCancelResponse>(`${QUERY_BASE}/${connectionId}/cancel`, {
      method: "POST",
      body: { pid } satisfies QueryCancelRequest,
      token,
      auth: true,
      signal,
    });
  }

  explain(
    connectionId: string,
    body: QueryExplainRequest,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<QueryExplainResponse>> {
    const validation = validateSqlRequest(body.sql, MAX_SQL_LENGTH);
    if (!validation.valid)
      return Promise.resolve(validationFailure<QueryExplainResponse>(validation.errors));

    return this.client.request<QueryExplainResponse>(`${QUERY_BASE}/${connectionId}/explain`, {
      method: "POST",
      body,
      token,
      auth: true,
      signal,
    });
  }

  explainAi(
    connectionId: string,
    body: QueryExplainAiRequest,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<QueryExplainAiResponse>> {
    const validation = this.validateExplainAiInput(body);
    if (!validation.valid)
      return Promise.resolve(validationFailure<QueryExplainAiResponse>(validation.errors));

    return this.client.request<QueryExplainAiResponse>(`${QUERY_BASE}/${connectionId}/explain-ai`, {
      method: "POST",
      body,
      token,
      auth: true,
      signal,
    });
  }

  describe(
    connectionId: string,
    body: QueryDescribeRequest,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<QueryDescribeResponse>> {
    const validation = validateSqlRequest(body.sql, MAX_SQL_LENGTH);
    if (!validation.valid)
      return Promise.resolve(validationFailure<QueryDescribeResponse>(validation.errors));

    return this.client.request<QueryDescribeResponse>(`${QUERY_BASE}/${connectionId}/describe`, {
      method: "POST",
      body,
      token,
      auth: true,
      signal,
    });
  }

  history(
    connectionId: string,
    params: QueryHistoryParams = {},
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<QueryHistoryResponse>> {
    return this.client.request<QueryHistoryResponse>(
      `${QUERY_BASE}/${connectionId}/history${query(params as Record<string, unknown>)}`,
      { token, auth: true, signal }
    );
  }

  clearHistory(
    connectionId: string,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    return this.client.request<void>(`${QUERY_BASE}/${connectionId}/history`, {
      method: "DELETE",
      token,
      auth: true,
      signal,
      expectedStatuses: [204],
    });
  }

  saved(
    connectionId: string,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<QuerySavedResponse>> {
    return this.client.request<QuerySavedResponse>(`${QUERY_BASE}/${connectionId}/saved`, {
      token,
      auth: true,
      signal,
    });
  }

  save(
    connectionId: string,
    body: QuerySaveRequest,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<QuerySaveResponse>> {
    const validation = validateSaveRequest(body);
    if (!validation.valid)
      return Promise.resolve(validationFailure<QuerySaveResponse>(validation.errors));

    return this.client.request<QuerySaveResponse>(`${QUERY_BASE}/${connectionId}/saved`, {
      method: "POST",
      body,
      token,
      auth: true,
      signal,
      expectedStatuses: [201],
    });
  }

  deleteSaved(
    connectionId: string,
    queryId: string,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    return this.client.request<void>(`${QUERY_BASE}/${connectionId}/saved/${queryId}`, {
      method: "DELETE",
      token,
      auth: true,
      signal,
      expectedStatuses: [204],
    });
  }

  validateExplainAiInput(body: QueryExplainAiRequest): ValidationResult {
    return validateSqlRequest(body.sql, MAX_AI_SQL_LENGTH);
  }

  getExplainEligibility(sql: string): QueryExplainEligibility {
    const stripped = stripSqlComments(sql).trim();
    if (!stripped) return { isDmlExplainable: false, reason: "Enter a SQL statement first." };
    if (/^explain\b/i.test(stripped))
      return {
        isDmlExplainable: false,
        reason: "Send the underlying SQL statement only; the API adds EXPLAIN.",
      };
    if (!EXPLAINABLE_SQL_PATTERN.test(stripped))
      return {
        isDmlExplainable: false,
        reason: "DB EXPLAIN is only available for DML statements.",
      };
    return { isDmlExplainable: true };
  }

  isWriteStatement(sql: string): boolean {
    const stripped = stripSqlComments(sql).trim();
    return WRITE_SQL_PATTERN.test(stripped);
  }

  classifyFailure(failure: ApiFailure): QueryFailureType {
    if (failure.meta.status === 401) return "unauthorized";
    if (failure.meta.status === 403)
      return detailText(failure.error.detail)?.toLowerCase().includes("workspace")
        ? "workspace_required"
        : "forbidden";
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 400) return "bad_request";
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 503) return "service_unavailable";
    return "unknown";
  }
}

async function* parseQueryEventStream(
  body: ReadableStream<Uint8Array>
): AsyncIterable<QueryStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";
      for (const event of events) {
        const parsed = parseSseEvent(event);
        if (parsed) yield parsed;
      }
    }

    buffer += decoder.decode();
    const parsed = parseSseEvent(buffer);
    if (parsed) yield parsed;
  } finally {
    reader.releaseLock();
  }
}

function parseSseEvent(event: string): QueryStreamEvent | null {
  const data = event
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;

  const parsed: unknown = JSON.parse(data);
  return isQueryStreamEvent(parsed) ? parsed : null;
}

function isQueryStreamEvent(value: unknown): value is QueryStreamEvent {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  if (value.type === "meta") return typeof value.pid === "number";
  if (value.type === "done") return true;
  if (value.type === "error") return typeof value.error === "string";
  if (value.type === "chunk") {
    return (
      typeof value.chunk === "number" &&
      Array.isArray(value.columns) &&
      Array.isArray(value.rows) &&
      typeof value.count === "number"
    );
  }
  return false;
}

function validateSqlRequest(sql: string, maxLength: number): ValidationResult {
  const errors: string[] = [];
  if (!sql.trim()) errors.push("SQL is required.");
  if (sql.length > maxLength)
    errors.push(`SQL must be ${maxLength.toLocaleString()} characters or fewer.`);
  return { valid: errors.length === 0, errors };
}

function validateSaveRequest(body: QuerySaveRequest): ValidationResult {
  const errors = validateSqlRequest(body.sql, MAX_SQL_LENGTH).errors;
  if (!body.name.trim()) errors.push("Name is required.");
  if (body.name.length > 255) errors.push("Name must be 255 characters or fewer.");
  if (body.description !== undefined && body.description.length > MAX_SAVE_DESCRIPTION_LENGTH)
    errors.push("Description must be 2,000 characters or fewer.");
  if (body.tags !== undefined && body.tags.length > MAX_SAVE_TAGS)
    errors.push("Tags must contain 20 items or fewer.");
  return { valid: errors.length === 0, errors };
}

function validationFailure<T>(errors: string[]): ApiResult<T> {
  return {
    ok: false,
    error: { error: errors.join(" "), detail: errors.join(" "), status: 422 },
    meta: { status: 422, headers: new Headers(), contentType: "application/json" },
  };
}

function validationStreamFailure(errors: string[]): QueryStreamResult {
  return {
    ok: false,
    error: { error: errors.join(" "), detail: errors.join(" "), status: 422 },
    meta: { status: 422, headers: new Headers(), contentType: "application/json" },
  };
}

function query(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export function stripSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--.*$/gm, " ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
