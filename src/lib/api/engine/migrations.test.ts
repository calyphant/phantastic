import { describe, expect, it, vi } from "vitest";

// ApiClient reads `$app/env/public` for its default base URL. Stub it so
// this test file can import MigrationsApi without pulling in SvelteKit's env
// pipeline. The base URL is irrelevant — classifyFailure never issues a
// request.
vi.mock("$app/env/public", () => ({ PUBLIC_API_BASE_URL: "" }));

const { ApiClient } = await import("../client");
const { MigrationsApi } = await import("./migrations");
import type { ApiErrorDetail, ApiFailure, MigrationNotFoundDomain } from "../types";

// The MigrationsApi surface is exercised end-to-end through the store tests;
// this file only pins the pure `classifyFailure` decision table, which is
// too easy to break subtly to leave uncovered.

const api = new MigrationsApi(new ApiClient({ baseUrl: "http://example.invalid" }));

function failure(
  status: number,
  detail: ApiErrorDetail = null,
  errorText = "error",
): ApiFailure {
  return {
    ok: false,
    error: { error: errorText, detail, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

describe("MigrationsApi.classifyFailure", () => {
  it("returns 'validation' for a 422", () => {
    expect(api.classifyFailure(failure(422, { code: "whatever", message: "unprocessable" }))).toBe("validation");
  });

  it("returns the domain-specific code from MIGRATION_ERROR_CODES when present", () => {
    expect(
      api.classifyFailure(failure(409, { code: "APPLY_LOCK_CONTENTION", message: "in progress" })),
    ).toBe("apply_lock_contention");
    expect(
      api.classifyFailure(failure(404, { code: "MIGRATION_NOT_FOUND", message: "gone" })),
    ).toBe("migration_not_found");
    expect(
      api.classifyFailure(failure(404, { code: "connection_not_found", message: "no such connection" })),
    ).toBe("connection_not_found");
  });

  it("prefers the explicit code over the caller's hint", () => {
    expect(
      api.classifyFailure(
        failure(404, { code: "APPROVAL_REQUEST_NOT_FOUND", message: "gone" }),
        "migration",
      ),
    ).toBe("approval_request_not_found");
  });

  it("returns connection_not_found on 404 with matching code even when a hint is supplied", () => {
    expect(
      api.classifyFailure(failure(404, { code: "connection_not_found", message: "no such connection" }), "migration"),
    ).toBe("connection_not_found");
  });

  it("uses the hint on a bare 404 with no code in the body", () => {
    const domains: Array<[MigrationNotFoundDomain, string]> = [
      ["migration", "migration_not_found"],
      ["approval_request", "approval_request_not_found"],
      ["apply_window", "apply_window_not_found"],
      ["force_audit", "force_audit_not_found"],
      ["migration_event", "migration_event_not_found"],
      ["notification", "notification_not_found"],
      ["promotion_environment", "promotion_environment_not_found"],
      ["promotion_bundle", "promotion_bundle_not_found"],
    ];
    for (const [hint, expected] of domains) {
      expect(api.classifyFailure(failure(404, "Not found"), hint)).toBe(expected);
    }
  });

  it("falls back to generic not_found on a bare 404 with no hint", () => {
    expect(api.classifyFailure(failure(404, "Not found"))).toBe("not_found");
    expect(api.classifyFailure(failure(404, null))).toBe("not_found");
  });

  it("returns 'unknown' for statuses outside the known branches", () => {
    expect(api.classifyFailure(failure(500))).toBe("unknown");
    expect(api.classifyFailure(failure(200))).toBe("unknown");
  });
});
