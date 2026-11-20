import { describe, expect, it } from "vitest";
import {
  ApiError,
  errorEnvelope,
  fieldErrorsOf,
  isApiError,
  nextActionsOf,
  toApiError,
} from "./errors";

const response = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, { status, headers });

describe("toApiError", () => {
  it("reads the backend envelope", () => {
    const error = toApiError(
      { code: "rate_limited", error: "Slow down", detail: "x", request_id: "r1" },
      response(429, { "retry-after": "7" })
    );
    expect(error).toMatchObject({
      status: 429,
      code: "rate_limited",
      message: "Slow down",
      requestId: "r1",
      retryAfter: 7,
    });
  });

  it("falls back to the response header for the request id", () => {
    const error = toApiError({ code: "x" }, response(400, { "x-request-id": "h1" }));
    expect(error.requestId).toBe("h1");
  });

  it("marks a missing response as a network error", () => {
    expect(toApiError(null)).toMatchObject({ status: 0, code: "network_error" });
  });

  it("marks a body without the envelope as unknown", () => {
    expect(toApiError("<html>", response(502))).toMatchObject({ status: 502, code: "unknown" });
  });

  it("reads the code and message from a bare FastAPI detail object", () => {
    const error = toApiError(
      { detail: { code: "APPLY_LOCK_CONTENTION", message: "Busy", next_actions: ["retry"] } },
      response(409)
    );
    expect(error).toMatchObject({ status: 409, code: "APPLY_LOCK_CONTENTION", message: "Busy" });
  });

  it("uses a bare string detail as the message and keeps the code unknown", () => {
    const error = toApiError({ detail: "Token has expired." }, response(401));
    expect(error).toMatchObject({ code: "unknown", message: "Token has expired." });
    expect(error.detail).toBe("Token has expired.");
  });

  it("prefers the envelope code over one inside detail", () => {
    const error = toApiError({ code: "HTTP_ERROR", error: "x", detail: { code: "INNER" } });
    expect(error.code).toBe("HTTP_ERROR");
  });

  it("ignores a bad Retry-After", () => {
    expect(
      toApiError({ code: "x" }, response(429, { "retry-after": "soon" })).retryAfter
    ).toBeNull();
  });
});

describe("errorEnvelope and isApiError", () => {
  it("round-trips through the envelope", () => {
    const original = new ApiError({
      status: 409,
      code: "conflict",
      message: "Stale",
      detail: { a: 1 },
    });
    const again = toApiError(errorEnvelope(original), response(409));
    expect(again).toMatchObject({ code: "conflict", message: "Stale", detail: { a: 1 } });
    expect(isApiError(again)).toBe(true);
    expect(isApiError(new Error("x"))).toBe(false);
  });
});

describe("fieldErrorsOf", () => {
  it("maps a 422 detail list to field paths without the request part", () => {
    const error = toApiError(
      {
        code: "VALIDATION_ERROR",
        error: "Request validation failed.",
        detail: [
          { loc: ["body", "email"], msg: "Invalid email", type: "value_error" },
          { loc: ["body", "windows", 0, "start"], msg: "Required", type: "missing" },
          { loc: ["query", "limit"], message: "Too large", type: "less_than_equal" },
          { loc: "nope", msg: "skipped" },
        ],
      },
      response(422)
    );
    expect(fieldErrorsOf(error)).toEqual([
      { path: ["email"], message: "Invalid email" },
      { path: ["windows", "0", "start"], message: "Required" },
      { path: ["limit"], message: "Too large" },
    ]);
  });

  it("is empty when the detail is not a list", () => {
    expect(fieldErrorsOf(toApiError({ code: "x", detail: "no" }, response(400)))).toEqual([]);
  });
});

describe("nextActionsOf", () => {
  it("reads names and objects alike", () => {
    const error = toApiError(
      {
        code: "ROLLBACK_ORDER_VIOLATION",
        error: "x",
        detail: {
          next_actions: ["rollback_head_first", { action: "provide_backup", backup_id: "b1" }, 7],
        },
      },
      response(409)
    );
    expect(nextActionsOf(error)).toEqual([
      { action: "rollback_head_first" },
      { action: "provide_backup", backup_id: "b1" },
    ]);
  });

  it("is empty without next_actions", () => {
    expect(nextActionsOf(toApiError({ code: "x", detail: "no" }, response(409)))).toEqual([]);
  });
});
