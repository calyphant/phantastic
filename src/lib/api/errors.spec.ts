import { describe, expect, it } from "vitest";
import { ApiError, errorEnvelope, isApiError, toApiError } from "./errors";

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
