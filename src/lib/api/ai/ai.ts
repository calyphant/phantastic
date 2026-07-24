import { detailText } from "../errors";
import type { ApiClient } from "../client";
import type {
  AiChatSessionCreateRequest,
  AiChatSessionCreateResponse,
  AiChatSessionListResponse,
  AiChatSessionResponse,
  AiChatTurnRequest,
  AiFailureType,
  AiGenerateSqlRequest,
  AiOptimizeRequest,
  AiOptimizeResponse,
  AiQuotaResponse,
  AiRegisterSqlMigrationRequest,
  AiRegisterSqlMigrationResponse,
  AiSchemaChangeRequest,
  AiSchemaChangeResponse,
  AiStatusResponse,
  AiStreamEvent,
  AiStreamOptions,
  AiStreamResult,
  AiTaskRequest,
  AiTaskResponse,
  ApiFailure,
  ApiResult,
  ValidationResult,
} from "../types";
import { readAiSseStream } from "./stream";

const AI_BASE = "/ai";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const READ_ONLY_SAFETY = {
  mode: "read_only_assistant",
  allow_execution: false,
  allow_destructive_sql: false,
} as const;

export class AiApi {
  constructor(private readonly client: ApiClient) {}

  status(signal?: AbortSignal): Promise<ApiResult<AiStatusResponse>> {
    return this.client.request<AiStatusResponse>(`${AI_BASE}/status`, {
      method: "GET",
      auth: false,
      signal,
      expectedStatuses: [200],
    });
  }

  quota(signal?: AbortSignal): Promise<ApiResult<AiQuotaResponse>> {
    return this.client.request<AiQuotaResponse>(`${AI_BASE}/quota`, {
      method: "GET",
      auth: true,
      signal,
      expectedStatuses: [200],
    });
  }

  generateSqlStream(
    connectionId: string,
    body: AiGenerateSqlRequest,
    options: AiStreamOptions = {}
  ): Promise<AiStreamResult> {
    return this.openStream(`${AI_BASE}/${encodeURIComponent(connectionId)}/sql`, body, options);
  }

  explainStream(
    connectionId: string,
    body: AiOptimizeRequest,
    options: AiStreamOptions = {}
  ): Promise<AiStreamResult> {
    return this.openStream(`${AI_BASE}/${encodeURIComponent(connectionId)}/explain`, body, options);
  }

  optimize(
    connectionId: string,
    body: AiOptimizeRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<AiOptimizeResponse>> {
    return this.client.request<AiOptimizeResponse>(
      `${AI_BASE}/${encodeURIComponent(connectionId)}/optimize`,
      {
        method: "POST",
        body,
        auth: true,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  task(
    connectionId: string,
    body: AiTaskRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<AiTaskResponse>> {
    return this.client.request<AiTaskResponse>(
      `${AI_BASE}/${encodeURIComponent(connectionId)}/task`,
      {
        method: "POST",
        body,
        auth: true,
        signal,
        expectedStatuses: [200],
      }
    );
  }

  taskStream(
    connectionId: string,
    body: AiTaskRequest,
    options: AiStreamOptions = {}
  ): Promise<AiStreamResult> {
    return this.openStream(`${AI_BASE}/${encodeURIComponent(connectionId)}/task/stream`, body, options);
  }

  schemaChange(
    connectionId: string,
    body: AiSchemaChangeRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<AiSchemaChangeResponse>> {
    return this.client.request<AiSchemaChangeResponse>(
      `${AI_BASE}/${encodeURIComponent(connectionId)}/schema-change`,
      { method: "POST", body, auth: true, signal, expectedStatuses: [200] }
    );
  }

  registerSqlMigration(
    connectionId: string,
    body: AiRegisterSqlMigrationRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<AiRegisterSqlMigrationResponse>> {
    return this.client.request<AiRegisterSqlMigrationResponse>(
      `${AI_BASE}/${encodeURIComponent(connectionId)}/sql/migration`,
      { method: "POST", body, auth: true, signal, expectedStatuses: [200] }
    );
  }

  // ─── Multi-turn chat (ai.chat.v1) ────────────────────────────────────────
  // Dark-launched behind AI_CHAT_ENABLED; every route returns 503 until enabled.
  // Gate chat UI on AiStatusResponse.chat_enabled before calling these.

  createChatSession(
    connectionId: string,
    body: AiChatSessionCreateRequest,
    signal?: AbortSignal
  ): Promise<ApiResult<AiChatSessionCreateResponse>> {
    return this.client.request<AiChatSessionCreateResponse>(
      `${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions`,
      { method: "POST", body, auth: true, signal, expectedStatuses: [201] }
    );
  }

  chatTurnStream(
    connectionId: string,
    sessionId: string,
    body: AiChatTurnRequest,
    options: AiStreamOptions = {},
    idempotencyKey?: string
  ): Promise<AiStreamResult> {
    // Optional Idempotency-Key makes a network retry safe against double-charge.
    const headers = idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined;
    return this.openStream(
      `${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions/${encodeURIComponent(sessionId)}`,
      body,
      options,
      headers
    );
  }

  getChatSession(
    connectionId: string,
    sessionId: string,
    signal?: AbortSignal
  ): Promise<ApiResult<AiChatSessionResponse>> {
    return this.client.request<AiChatSessionResponse>(
      `${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions/${encodeURIComponent(sessionId)}`,
      { method: "GET", auth: true, signal, expectedStatuses: [200] }
    );
  }

  deleteChatSession(
    connectionId: string,
    sessionId: string,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    return this.client.request<void>(
      `${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions/${encodeURIComponent(sessionId)}`,
      { method: "DELETE", auth: true, signal, expectedStatuses: [204] }
    );
  }

  listChatSessions(
    connectionId: string,
    signal?: AbortSignal
  ): Promise<ApiResult<AiChatSessionListResponse>> {
    return this.client.request<AiChatSessionListResponse>(
      `${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions`,
      { method: "GET", auth: true, signal, expectedStatuses: [200] }
    );
  }

  validateConnectionId(connectionId: string): ValidationResult {
    if (!UUID_PATTERN.test(connectionId))
      return { valid: false, errors: ["Connection id must be a valid UUID."] };
    return { valid: true, errors: [] };
  }

  validateTaskRequest(body: AiTaskRequest): ValidationResult {
    if (body.contract_version !== undefined && body.contract_version !== "ai.v1") {
      return { valid: false, errors: ["AI task contract_version must be ai.v1."] };
    }
    if (!body.intent.trim()) return { valid: false, errors: ["Intent is required."] };
    if (
      body.safety.mode !== READ_ONLY_SAFETY.mode ||
      body.safety.allow_execution ||
      body.safety.allow_destructive_sql
    ) {
      return { valid: false, errors: ["AI tasks must use read-only safety settings."] };
    }
    if (
      (body.task === "query_explain" || body.task === "query_optimize") &&
      !body.context?.sql?.trim()
    ) {
      return { valid: false, errors: ["SQL context is required for query AI tasks."] };
    }
    return { valid: true, errors: [] };
  }

  classifyFailure(failure: ApiFailure): AiFailureType {
    const status = failure.meta.status;
    const detail = detailText(failure.error.detail)?.toLowerCase() ?? "";
    if (status === 400)
      return detail.includes("cache") ? "schema_cache_not_ready" : "sql_validation_failed";
    if (status === 401) return "unauthorized";
    if (status === 402) return "payment_required";
    if (status === 403)
      return detail.includes("privilege") ? "insufficient_privileges" : "workspace_forbidden";
    if (status === 404) return "connection_not_found";
    if (status === 409) return "chat_session_limit";
    if (status === 413) return "context_too_large";
    if (status === 422) return "validation";
    if (status === 429) return detail.includes("quota") ? "quota_exhausted" : "rate_limited";
    if (status === 502) return "upstream_ai_error";
    if (status === 503) return "ai_unavailable";
    return "unknown";
  }

  private async openStream(
    path: string,
    body: unknown,
    options: AiStreamOptions,
    extraHeaders?: Record<string, string>
  ): Promise<AiStreamResult> {
    const headers = new Headers({ "Content-Type": "application/json" });
    const token = this.client.accessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (extraHeaders) {
      for (const [key, value] of Object.entries(extraHeaders)) headers.set(key, value);
    }
    const response = await fetch(this.client.url(path), {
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
    if (!response.ok) {
      const detail = response.headers.get("content-type")?.includes("application/json")
        ? await response.json().catch(() => undefined)
        : undefined;
      const message =
        typeof detail === "object" && detail && "detail" in detail
          ? String(detail.detail)
          : response.statusText;
      return {
        ok: false,
        error: { error: message, detail: message, status: response.status },
        meta,
      };
    }
    if (!meta.contentType.includes("text/event-stream")) {
      return {
        ok: false,
        error: {
          error: "AI endpoint did not return an event stream.",
          detail: null,
          status: response.status,
        },
        meta,
      };
    }
    options.onStart?.(meta);
    const source = readAiSseStream(response);
    async function* stream() {
      try {
        for await (const event of source) {
          if (event.type === "chunk") options.onChunk?.(event);
          if (event.type === "envelope") options.onEnvelope?.(event);
          if (event.type === "done") options.onDone?.();
          if (event.type === "error") options.onError?.(event);
          yield event;
        }
      } finally {
        if (options.signal?.aborted) options.onAbort?.();
      }
    }
    return { ok: true, stream: stream(), meta };
  }
}
