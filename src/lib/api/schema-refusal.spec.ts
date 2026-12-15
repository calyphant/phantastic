import { describe, expect, it } from "vitest";
import { schemaRefusal, toApiError, type SchemaRefusalCode } from "#lib/api/index.ts";

// Phase 5 task 6 (D13): every declared HTTP refusal, a plain-string detail and an unknown code.

const refusal = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  schemaRefusal(toApiError(body, new Response(null, { status, headers })));

const envelope = (code: string, message = "Server words") => ({
  code,
  error: message,
  detail: { code, message, status: "blocked" },
  request_id: "r1",
});

describe("schemaRefusal", () => {
  it.each([
    [409, "MIGRATION_REGISTRATION_REQUIRED", "registration_required"],
    [409, "DIRECT_APPLY_NOT_ALLOWED", "registration_required"],
    [400, "GRANTEE_ROLE_NOT_FOUND", "grantee_not_found"],
    [400, "PRIVILEGE_NOT_SUPPORTED", "privilege_not_supported"],
    [409, "EXTENSION_OWNED_OBJECT", "extension_owned"],
  ] as const)("reads %i %s as %s with the server's words", (status, code, kind) => {
    expect(refusal(status, envelope(code))).toEqual({ kind, message: "Server words" });
  });

  it.each(["BODY_PATH_MISMATCH", "OPTIONS_MOVED_TO_BODY"] as const)(
    "reads %s as a console bug",
    (code) => {
      expect(refusal(400, envelope(code))).toEqual({ kind: "client_bug", code });
    }
  );

  it.each([
    "SCHEMA_REQUEST_INVALID",
    "NO_COLUMN_CHANGES",
    "EXPRESSION_INVALID",
    "SCHEMA_NAME_INVALID",
    "BACKUP_FILE_TOO_LARGE",
    // A stored migration the semantic-diff scratch guard refuses (2026-12-13).
    "SCRATCH_SQL_REFUSED",
  ] as const)("reads 400 %s as a bad request with the server's words", (code) => {
    expect(refusal(400, envelope(code))).toEqual({ kind: "bad_request", message: "Server words" });
  });

  it("reads NO_WORKSPACE as a console bug shown as unknown", () => {
    expect(refusal(400, envelope("NO_WORKSPACE"))).toEqual({ kind: "unknown" });
  });

  it("reads HTTP_ERROR from its error text, with no detail", () => {
    expect(refusal(400, { code: "HTTP_ERROR", error: "name is too long", detail: null })).toEqual({
      kind: "bad_request",
      message: "name is too long",
    });
  });

  it("reads the coded 403s", () => {
    expect(
      refusal(403, {
        code: "READ_ONLY_CONNECTION",
        error: "read only",
        detail: {
          hint: "Use a writable role",
          current_role: "reader",
          missing_privileges: ["CREATE"],
        },
      })
    ).toEqual({
      kind: "read_only",
      hint: "Use a writable role",
      currentRole: "reader",
      missingPrivileges: ["CREATE"],
    });
    expect(refusal(403, { code: "ACCESS_UNVERIFIED" }).kind).toBe("access_unverified");
    expect(refusal(403, { code: "INSUFFICIENT_ROLE" }).kind).toBe("insufficient_role");
  });

  it("reads 422, 429 with Retry-After, 503 and 404", () => {
    expect(refusal(422, { detail: [] }).kind).toBe("invalid_fields");
    expect(refusal(429, { code: "RATE_LIMITED" }, { "retry-after": "30" })).toEqual({
      kind: "rate_limited",
      retryAfter: 30,
    });
    expect(refusal(503, { code: "DATABASE_UNAVAILABLE" }).kind).toBe("unavailable");
    expect(refusal(404, { code: "TABLE_NOT_FOUND" }).kind).toBe("not_found");
  });

  it("reads a plain-string detail and an unknown code as unknown", () => {
    expect(refusal(400, { detail: "Something broke" }).kind).toBe("unknown");
    expect(refusal(409, envelope("SOMETHING_NEW")).kind).toBe("unknown");
    expect(schemaRefusal(new Error("network")).kind).toBe("unknown");
  });

  it("types the codes from the generated enum", () => {
    // @ts-expect-error a code outside the generated enum is refused.
    const bad: SchemaRefusalCode = "NOT_A_CODE";
    expect(bad).toBe("NOT_A_CODE");
  });
});
