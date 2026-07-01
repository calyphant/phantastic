// src/lib/api/engine/pubsub.ts
import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  PubSubReconnectPlan,
  PubSubSseEvent,
  PubSubWebSocketClientMessage,
  PubSubWebSocketCloseType,
  PubSubWebSocketServerMessage,
  ValidationResult,
} from "../types";

const WORKSPACE_WS_PATH = "/teams/workspaces";
const MAX_WS_FRAME_BYTES = 65_536;
const FAST_BACKOFF_MS = 1_000;
const LIMITED_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 30_000;
const HYDRATION_DEBOUNCE_MS = 250;

export class PubSubApi {
  constructor(private readonly client: ApiClient) {}

  workspaceWebSocketUrl(workspaceId: string, token: string): ApiResult<string> {
    const validation = mergeValidationResults(
      validateWorkspaceIdInput(workspaceId),
      validateWebSocketTokenInput(token)
    );
    if (!validation.valid) return validationFailure(validation.errors);

    const httpUrl = this.client.url(`${WORKSPACE_WS_PATH}/${encodeURIComponent(workspaceId)}/ws`);
    const url = new URL(websocketUrlFromHttpUrl(httpUrl));
    url.searchParams.set("token", token);
    return success(url.toString(), 200, "text/plain");
  }

  openWorkspaceWebSocket(
    workspaceId: string,
    token: string,
    protocols?: string | string[],
    webSocketConstructor?: typeof WebSocket | null
  ): ApiResult<WebSocket> {
    const url = this.workspaceWebSocketUrl(workspaceId, token);
    if (!url.ok) return url;
    const WebSocketConstructor =
      webSocketConstructor ??
      (typeof globalThis.WebSocket === "undefined" ? null : globalThis.WebSocket);
    if (!WebSocketConstructor) return validationFailure(["WebSocket is not available"]);
    return success(new WebSocketConstructor(url.data, protocols), 101, "application/json");
  }

  parseWebSocketMessage(
    data: string,
    expectedWorkspaceId?: string
  ): ApiResult<PubSubWebSocketServerMessage> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return validationFailure(["WebSocket message must be valid JSON"]);
    }
    if (!isRecord(parsed)) return validationFailure(["WebSocket message must be an object"]);
    if (parsed.type === "ping") return success({ type: "ping" }, 200, "application/json");
    if (parsed.type === "pong") return success({ type: "pong" }, 200, "application/json");
    const validation = validateEventEnvelope(parsed, expectedWorkspaceId);
    if (!validation.valid) return validationFailure(validation.errors);
    return success(parsed as PubSubWebSocketServerMessage, 200, "application/json");
  }

  serializePingMessage(
    message: PubSubWebSocketClientMessage = { type: "ping" }
  ): ApiResult<string> {
    if (message.type !== "ping")
      return validationFailure(["Only ping messages can be sent to the workspace WebSocket"]);
    const serialized = JSON.stringify(message);
    if (new TextEncoder().encode(serialized).byteLength > MAX_WS_FRAME_BYTES)
      return validationFailure(["WebSocket message exceeds the 64 KB frame limit"]);
    return success(serialized, 200, "application/json");
  }

  classifyWebSocketClose(code: number): PubSubWebSocketCloseType {
    if (code === 4001) return "missing_token";
    if (code === 4003) return "access_revoked";
    if (code === 4009) return "connection_limit";
    if (code === 1008) return "rate_limited";
    if (code === 1009) return "message_too_big";
    if (code === 1000) return "normal";
    if (code === 1001) return "server_going_away";
    if (code === 1006) return "abnormal";
    return "unknown";
  }

  reconnectPlan(code: number, attempt: number): PubSubReconnectPlan {
    const closeType = this.classifyWebSocketClose(code);
    if (
      closeType === "missing_token" ||
      closeType === "access_revoked" ||
      closeType === "message_too_big"
    ) {
      return {
        reconnect: false,
        delay_ms: null,
        close_type: closeType,
        requires_fresh_token: true,
      };
    }
    const base =
      closeType === "connection_limit" || closeType === "rate_limited"
        ? LIMITED_BACKOFF_MS
        : FAST_BACKOFF_MS;
    const delay = Math.min(base * 2 ** Math.max(0, attempt), MAX_BACKOFF_MS);
    return { reconnect: true, delay_ms: delay, close_type: closeType, requires_fresh_token: true };
  }

  hydrationDebounceMs(): number {
    return HYDRATION_DEBOUNCE_MS;
  }

  parseSseFrame(frame: string): ApiResult<PubSubSseEvent | null> {
    const data = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data) return success(null, 200, "text/event-stream");
    try {
      const parsed = JSON.parse(data) as unknown;
      if (!isRecord(parsed)) return validationFailure(["SSE event data must be a JSON object"]);
      if (parsed.type === "chunk")
        return success({ type: "chunk", data: parsed }, 200, "text/event-stream");
      if (parsed.type === "done" || parsed.done === true)
        return success({ type: "done" }, 200, "text/event-stream");
      if (parsed.type === "error" || typeof parsed.error === "string")
        return success(
          {
            type: "error",
            error: String(parsed.error ?? "Stream failed"),
            status: typeof parsed.status === "number" ? parsed.status : undefined,
          },
          200,
          "text/event-stream"
        );
      if (parsed.type === "meta" && typeof parsed.pid === "number")
        return success({ type: "meta", pid: parsed.pid }, 200, "text/event-stream");
      return success({ type: "chunk", data: parsed }, 200, "text/event-stream");
    } catch {
      return validationFailure(["SSE event data must be valid JSON"]);
    }
  }
}

function validateEventEnvelope(
  value: Record<string, unknown>,
  expectedWorkspaceId?: string
): ValidationResult {
  const errors: string[] = [];
  if (typeof value.event !== "string" || value.event.length < 1 || value.event.length > 64)
    errors.push("event must be a 1-64 character string");
  if (typeof value.workspace_id !== "string" || !UUID_PATTERN.test(value.workspace_id))
    errors.push("workspace_id must be a UUID");
  if (expectedWorkspaceId && value.workspace_id !== expectedWorkspaceId)
    errors.push("workspace_id must match the connected workspace");
  if (
    value.entity_id !== null &&
    value.entity_id !== undefined &&
    (typeof value.entity_id !== "string" || value.entity_id.length > 64)
  )
    errors.push("entity_id must be null or a string up to 64 characters");
  if (
    value.role !== null &&
    value.role !== undefined &&
    (typeof value.role !== "string" || value.role.length > 32)
  )
    errors.push("role must be null or a string up to 32 characters");
  return { valid: errors.length === 0, errors };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateWorkspaceIdInput(workspaceId: string): ValidationResult {
  const errors: string[] = [];
  if (!workspaceId) errors.push("workspace_id is required");
  else if (!UUID_PATTERN.test(workspaceId)) errors.push("workspace_id must be a UUID");
  return { valid: errors.length === 0, errors };
}

function validateWebSocketTokenInput(token: string): ValidationResult {
  const errors: string[] = [];
  if (!token?.trim()) errors.push("token is required");
  return { valid: errors.length === 0, errors };
}

function mergeValidationResults(...results: ValidationResult[]): ValidationResult {
  const errors = results.flatMap((result) => result.errors);
  return { valid: errors.length === 0, errors };
}

function validationFailure(errors: string[]): ApiFailure {
  return {
    ok: false,
    error: {
      error: errors.join(" "),
      detail: errors.map((msg) => ({ type: "value_error", loc: ["body"], msg })),
      status: 422,
    },
    meta: { status: 422, headers: new Headers(), contentType: "application/json" },
  } as ApiFailure;
}

function success<T>(data: T, status: number, contentType: string): ApiResult<T> {
  return { ok: true, data, meta: { status, headers: new Headers(), contentType } };
}

function websocketUrlFromHttpUrl(httpUrl: string): string {
  if (httpUrl.startsWith("https://")) return `wss://${httpUrl.slice("https://".length)}`;
  if (httpUrl.startsWith("http://")) return `ws://${httpUrl.slice("http://".length)}`;
  return httpUrl;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
