import { describe, expect, it } from "vitest";
import {
  ApiError,
  aiStreamStatusKind,
  classifyAiFailure,
  type AiErrorCode,
} from "#lib/api/index.ts";

const ALL_AI_CODES: AiErrorCode[] = [
  "AI_REQUEST_INVALID",
  "AI_CONTEXT_SQL_REQUIRED",
  "AI_SAFETY_VIOLATION",
  "AI_TASK_UNSUPPORTED",
  "SCHEMA_CACHE_NOT_READY",
  "CONNECTION_NOT_FOUND",
  "CHAT_SESSION_NOT_FOUND",
  "AI_CONTEXT_TOO_LARGE",
  "AI_QUOTA_EXHAUSTED",
  "CHAT_SESSION_LIMIT_REACHED",
  "CHAT_SESSION_CREATE_FAILED",
  "AI_PROVIDER_FAILED",
  "AI_QUOTA_UNAVAILABLE",
  "AI_DISABLED",
  "CHAT_DISABLED",
  "HTTP_ERROR",
];

describe("classifyAiFailure", () => {
  it.each(ALL_AI_CODES)("maps AIErrorResponse code %s", (code) => {
    const failure = classifyAiFailure(
      new ApiError({
        status: code === "AI_QUOTA_EXHAUSTED" ? 429 : 400,
        code,
        message: `msg ${code}`,
        retryAfter: code === "AI_QUOTA_EXHAUSTED" ? 60 : null,
      })
    );
    expect(failure.code).toBe(code);
    expect(failure.message).toBe(`msg ${code}`);
    if (code === "SCHEMA_CACHE_NOT_READY") expect(failure.kind).toBe("schema_cache_not_ready");
    if (code === "AI_QUOTA_EXHAUSTED") expect(failure.retryAfter).toBe(60);
  });

  it("maps RateLimitErrorResponse, role/API-key scope, and Retry-After", () => {
    expect(
      classifyAiFailure(
        new ApiError({ status: 429, code: "RATE_LIMITED", message: "Slow down", retryAfter: 15 })
      )
    ).toEqual({
      kind: "rate_limited",
      code: "RATE_LIMITED",
      status: 429,
      message: "Slow down",
      retryAfter: 15,
    });

    expect(
      classifyAiFailure(new ApiError({ status: 403, code: "INSUFFICIENT_ROLE", message: "Denied" }))
        .kind
    ).toBe("role");
    expect(
      classifyAiFailure(
        new ApiError({ status: 403, code: "API_KEY_SCOPE_INSUFFICIENT", message: "Read key" })
      ).kind
    ).toBe("api_key_scope");
  });

  it.each([
    [400, "invalid"],
    [403, "role"],
    [404, "not_found"],
    [409, "conflict"],
    [413, "context_too_large"],
    [422, "invalid"],
    [429, "rate_limited"],
    [502, "provider_failed"],
    [503, "unavailable"],
  ] as const)("maps SSE stream status %d to %s", (status, expected) => {
    expect(aiStreamStatusKind(status)).toBe(expected);
    const failure = classifyAiFailure(
      new ApiError({
        status: 200,
        code: "stream_error",
        message: "mid-stream fail",
        detail: { type: "error", error: "Upstream error", status },
      })
    );
    expect(failure.kind).toBe(expected);
    expect(failure.status).toBe(status);
    expect(failure.message).toBe("Upstream error");
  });

  it("maps uncoded HTTP 503 to unavailable instead of disabled", () => {
    const failure = classifyAiFailure(
      new ApiError({ status: 503, code: "HTTP_ERROR", message: "Service temporarily down" })
    );
    expect(failure.kind).toBe("unavailable");
  });
});
