import { readSseStream } from "./stream";
import type { ApiClient } from "../client";
import type {
  AiSqlMigrationRequest,
  AiStreamEvent,
  AiStreamOptions,
  AiStreamResult,
  AiStructuredSchemaChangeRequest,
  ApiError,
  ResponseMeta,
  SchemaChangeResult,
  SseChunkEvent,
  AiTaskRequest,
  AiTaskResponse,
  AiTaskStreamOptions,
} from "../types";

function hasType(event: SseChunkEvent): event is Extract<SseChunkEvent, { type: string }> {
  return "type" in event;
}

function hasError(
  event: SseChunkEvent
): event is { type: "error"; error: string } | { error: string } {
  return "error" in event;
}

const RECOMMENDED_SSE_HEADERS = [
  { key: "cache-control", expected: "no-cache" },
  { key: "x-accel-buffering", expected: "no" },
  { key: "content-encoding", expected: "none" },
] as const;

export class AiApi {
  constructor(private client: ApiClient) {}

  status() {
    return this.client.request<{
      available: boolean;
      default_model: string;
      thinking_model: string;
    }>("/ai/status");
  }
  quota() {
    return this.client.request<{
      tier: string;
      daily_limit: number;
      used_today: number;
      remaining: number;
      unlimited: boolean;
      resets_at: string;
    }>("/ai/quota");
  }

  schemaChange(connectionId: string, body: AiStructuredSchemaChangeRequest) {
    return this.client.request<SchemaChangeResult>(`/ai/${connectionId}/schema-change`, {
      method: "POST",
      body,
    });
  }

  acceptSqlMigration(connectionId: string, body: AiSqlMigrationRequest) {
    return this.client.request<SchemaChangeResult>(`/ai/${connectionId}/sql/migration`, {
      method: "POST",
      body,
      expectedStatuses: [201, 200, 202],
    });
  }

  generateSql(
    connectionId: string,
    body: { natural_language: string; use_thinking_model?: boolean }
  ) {
    return this.client.requestRaw(`/ai/${connectionId}/sql`, { method: "POST", body });
  }

  generateSqlStream(
    connectionId: string,
    body: { natural_language: string; use_thinking_model?: boolean },
    options: AiStreamOptions = {}
  ): Promise<AiStreamResult> {
    return this.aiStream(`/ai/${connectionId}/sql`, body, options);
  }

  explain(connectionId: string, body: { sql: string; use_thinking_model?: boolean }) {
    return this.client.requestRaw(`/ai/${connectionId}/explain`, { method: "POST", body });
  }

  explainStream(
    connectionId: string,
    body: { sql: string; use_thinking_model?: boolean },
    options: AiStreamOptions = {}
  ): Promise<AiStreamResult> {
    return this.aiStream(`/ai/${connectionId}/explain`, body, options);
  }

  optimize(connectionId: string, body: { sql: string; use_thinking_model?: boolean }) {
    return this.client.request<{
      suggestions: {
        indexes: string[];
        rewrites: Array<{ original: string; improved: string; reason: string }>;
        warnings: string[];
      };
      model_used: string;
    }>(`/ai/${connectionId}/optimize`, { method: "POST", body });
  }

  task(connectionId: string, body: AiTaskRequest) {
    return this.client.request<AiTaskResponse>(`/ai/${connectionId}/task`, {
      method: "POST",
      body,
    });
  }

  taskStream(
    connectionId: string,
    body: AiTaskRequest,
    options: AiTaskStreamOptions = {}
  ): Promise<AiStreamResult> {
    if (options.strictContractVersion && body.contract_version !== "ai.v1") {
      return Promise.resolve({
        ok: false,
        level: "error",
        error: {
          error: `Unsupported AI contract version '${body.contract_version}'.`,
          code: "VALIDATION_ERROR",
          detail: { expected: "ai.v1", received: body.contract_version },
        },
        meta: {
          status: 422,
          contentType: "application/json",
          headers: new Headers(),
        },
      });
    }

    return this.aiStream(`/ai/${connectionId}/task`, body, options);
  }

  private async aiStream(
    path: string,
    body: unknown,
    options: AiStreamOptions
  ): Promise<AiStreamResult> {
    const response = await this.client.requestRaw(path, {
      method: "POST",
      body,
      headers: options.headers,
      signal: options.signal,
    });
    const meta = this.toMeta(response);

    if (!response.ok) {
      return {
        ok: false,
        level: "error",
        error: await this.parseApiError(response, meta),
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
          detail: {
            expected: "text/event-stream",
            received: contentType || null,
          },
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

    const diagnostics = this.inspectSseHeaders(response.headers);
    if (options.strictSseHeaders && diagnostics.missingRecommendedHeaders.length > 0) {
      return {
        ok: false,
        level: "error",
        error: {
          error: "SSE response is missing recommended anti-buffering headers.",
          code: "HTTP_ERROR",
          detail: diagnostics,
        },
        meta,
      };
    }

    options.onStart?.(meta);

    return {
      ok: true,
      level: diagnostics.missingRecommendedHeaders.length > 0 ? "warning" : "success",
      stream: this.wrapAiEventStream(readSseStream(response.body), options, meta),
      meta,
      diagnostics,
    };
  }

  private async *wrapAiEventStream(
    stream: AsyncGenerator<SseChunkEvent>,
    options: AiStreamOptions,
    meta: ResponseMeta
  ): AsyncGenerator<AiStreamEvent> {
    let terminalSeen = false;

    try {
      for await (const event of stream) {
        if (hasType(event) && event.type === "chunk" && typeof event.text === "string") {
          const chunkEvent: AiStreamEvent = { type: "chunk", text: event.text };
          options.onChunk?.(chunkEvent);
          yield chunkEvent;
          continue;
        }

        if (hasType(event) && event.type === "done") {
          terminalSeen = true;
          const doneEvent: AiStreamEvent = { type: "done" };
          options.onDone?.(doneEvent);
          yield doneEvent;
          return;
        }

        if ((hasType(event) && event.type === "error") || hasError(event)) {
          terminalSeen = true;
          const errorEvent: AiStreamEvent = {
            type: "error",
            error: event.error,
          };
          options.onError?.(errorEvent, meta);
          yield errorEvent;
          return;
        }
      }

      if (!terminalSeen) {
        const errorEvent: AiStreamEvent = {
          type: "error",
          error: "Stream ended before terminal event (done/error).",
        };
        options.onError?.(errorEvent, meta);
        yield errorEvent;
      }
    } catch (error) {
      const aborted =
        options.signal?.aborted ||
        (error instanceof DOMException && error.name === "AbortError") ||
        (error instanceof Error && /abort/i.test(error.message));

      if (aborted) {
        options.onAbort?.("Stream aborted by caller.");
        return;
      }

      const errorEvent: AiStreamEvent = {
        type: "error",
        error: error instanceof Error ? error.message : "Stream transport failed",
      };
      options.onError?.(errorEvent, meta);
      yield errorEvent;
    }
  }

  private toMeta(response: Response): ResponseMeta {
    return {
      status: response.status,
      requestId: response.headers.get("X-Request-ID") ?? undefined,
      processTimeMs: response.headers.get("X-Process-Time") ?? undefined,
      contentType: response.headers.get("content-type"),
      headers: response.headers,
    };
  }

  private async parseApiError(response: Response, meta: ResponseMeta): Promise<ApiError> {
    const rateLimitDetail = this.extractRateLimitDetail(meta.headers);

    try {
      const parsed = (await response.json()) as ApiError;
      if (response.status === 429) {
        return {
          ...parsed,
          code: parsed.code || "RATE_LIMITED",
          detail: {
            ...(typeof parsed.detail === "object" && parsed.detail ? parsed.detail : {}),
            ...(rateLimitDetail ?? {}),
          },
        };
      }
      return parsed;
    } catch {
      if (response.status === 429) {
        return {
          error: response.statusText || "Rate limited",
          code: "RATE_LIMITED",
          detail: rateLimitDetail ?? undefined,
        };
      }

      return { error: response.statusText || "Request failed", code: "HTTP_ERROR" };
    }
  }

  private extractRateLimitDetail(headers: Headers): Record<string, string> | null {
    const retryAfter = headers.get("retry-after");
    const remaining = headers.get("x-ratelimit-remaining") ?? headers.get("x-rate-limit-remaining");
    const limit = headers.get("x-ratelimit-limit") ?? headers.get("x-rate-limit-limit");
    const reset = headers.get("x-ratelimit-reset") ?? headers.get("x-rate-limit-reset");

    const detail: Record<string, string> = {};
    if (retryAfter) detail.retry_after = retryAfter;
    if (remaining) detail.remaining = remaining;
    if (limit) detail.limit = limit;
    if (reset) detail.reset = reset;

    return Object.keys(detail).length > 0 ? detail : null;
  }

  private inspectSseHeaders(headers: Headers): { missingRecommendedHeaders: string[] } {
    const missingRecommendedHeaders: string[] = [];

    for (const { key, expected } of RECOMMENDED_SSE_HEADERS) {
      const value = headers.get(key);
      if (!value || !value.toLowerCase().includes(expected)) {
        missingRecommendedHeaders.push(`${key}: ${expected}`);
      }
    }

    return { missingRecommendedHeaders };
  }
}
