import { describe, expect, it } from "vitest";
import {
  tableRefusal,
  toApiError,
  type RowRefusalCode,
  type TableRefusal,
  type ValueRefusalCode,
} from "#lib/api/index.ts";
import { otherHolder } from "#lib/testing/api/fixtures/tables.ts";

// Phase 4 task 4 (D10): every declared refusal body narrows to one kind, on `code` only.

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  toApiError(body, new Response(null, { status, headers }));

const envelope = (code: string, detail: Record<string, unknown>) => ({
  error: "refused",
  code,
  detail: { code, message: "refused", ...detail },
  request_id: "req-1",
});

const DB_DETAIL = "Key (buyer_id)=(424242) is not present in table users.";

const cases: [string, number, unknown, TableRefusal][] = [
  [
    "CHECK_VIOLATION",
    422,
    envelope("CHECK_VIOLATION", { table: "orders", constraint: "qty_positive", columns: ["qty"] }),
    {
      kind: "constraint",
      detail: {
        code: "CHECK_VIOLATION",
        message: "refused",
        table: "orders",
        constraint: "qty_positive",
        columns: ["qty"],
      },
    },
  ],
  [
    "UNIQUE_VIOLATION",
    409,
    envelope("UNIQUE_VIOLATION", {
      table: "users",
      constraint: "users_email_key",
      columns: ["email"],
    }),
    {
      kind: "constraint",
      detail: {
        code: "UNIQUE_VIOLATION",
        message: "refused",
        table: "users",
        constraint: "users_email_key",
        columns: ["email"],
      },
    },
  ],
  [
    "INVALID_VALUE",
    400,
    envelope("INVALID_VALUE", { column: "age", expected: "an integer" }),
    { kind: "invalid_value", column: "age", expected: "an integer" },
  ],
  [
    "UNKNOWN_COLUMN",
    400,
    envelope("UNKNOWN_COLUMN", { column: "nope" }),
    { kind: "unknown_column", column: "nope" },
  ],
  [
    "COLUMN_NOT_WRITABLE",
    422,
    envelope("COLUMN_NOT_WRITABLE", { column: "email_upper" }),
    { kind: "not_writable", column: "email_upper" },
  ],
  [
    "MASKED_VALUE_WRITE",
    422,
    envelope("MASKED_VALUE_WRITE", { column: "ssn" }),
    { kind: "masked_write", column: "ssn" },
  ],
  [
    "SENSITIVE_COLUMN_QUERY",
    422,
    envelope("SENSITIVE_COLUMN_QUERY", { column: "ssn" }),
    { kind: "sensitive_query", column: "ssn" },
  ],
  [
    "INVALID_DEFAULT",
    422,
    envelope("INVALID_DEFAULT", { column: "status" }),
    { kind: "invalid_default", column: "status" },
  ],
  [
    "PK_MISMATCH",
    422,
    envelope("PK_MISMATCH", { expected_columns: ["order_id", "sku"] }),
    { kind: "pk_mismatch", expectedColumns: ["order_id", "sku"] },
  ],
  ["NO_PRIMARY_KEY", 422, envelope("NO_PRIMARY_KEY", {}), { kind: "no_primary_key" }],
  ["STALE_SCHEMA", 409, { error: "stale", code: "STALE_SCHEMA" }, { kind: "stale_schema" }],
  [
    "CONFIRMATION_REQUIRED",
    409,
    { error: "token", code: "CONFIRMATION_REQUIRED" },
    { kind: "confirmation_required" },
  ],
  [
    "ROW_LOCKED",
    409,
    envelope("ROW_LOCKED", { holder: otherHolder, ttl: 21 }),
    { kind: "row_locked", holder: otherHolder, ttl: 21 },
  ],
  [
    "STALE_ROW",
    409,
    envelope("STALE_ROW", { conflicts: [{ column: "age", expected: 36, actual: 40 }] }),
    { kind: "stale_row", conflicts: [{ column: "age", expected: 36, actual: 40 }] },
  ],
  [
    "INSERT_FK_VIOLATION",
    409,
    envelope("INSERT_FK_VIOLATION", {
      constraint: "line_items_buyer_fk",
      column: "buyer_id",
      db_detail: DB_DETAIL,
    }),
    {
      kind: "foreign_key",
      code: "INSERT_FK_VIOLATION",
      constraint: "line_items_buyer_fk",
      column: "buyer_id",
    },
  ],
  [
    "FK_VIOLATION",
    409,
    envelope("FK_VIOLATION", { constraint: "line_items_buyer_fk", db_detail: DB_DETAIL }),
    { kind: "foreign_key", code: "FK_VIOLATION", constraint: "line_items_buyer_fk", column: null },
  ],
  [
    "INSUFFICIENT_ROLE",
    403,
    envelope("INSUFFICIENT_ROLE", {
      required_role: "editor",
      current_role: "viewer",
      allowed_roles: ["owner", "admin", "editor"],
    }),
    { kind: "insufficient_role" },
  ],
  [
    "READ_ONLY_CONNECTION",
    403,
    envelope("READ_ONLY_CONNECTION", {}),
    { kind: "read_only_connection" },
  ],
  ["ACCESS_UNVERIFIED", 403, envelope("ACCESS_UNVERIFIED", {}), { kind: "access_unverified" }],
  ["MISSING_GRANT", 403, envelope("MISSING_GRANT", {}), { kind: "missing_grant" }],
  ["RLS_VIOLATION", 403, envelope("RLS_VIOLATION", {}), { kind: "rls_violation" }],
  [
    "413 plain body",
    413,
    { detail: "Payload Too Large. Ingress connection severed." },
    { kind: "too_large" },
  ],
  ["503", 503, { error: "down", code: "DATABASE_UNAVAILABLE" }, { kind: "unavailable" }],
  ["404", 404, { error: "missing", code: "NOT_FOUND" }, { kind: "not_found" }],
  ["an unknown code", 409, envelope("SOMETHING_NEW", {}), { kind: "unknown" }],
];

describe("tableRefusal", () => {
  it.each(cases)("%s", (_name, status, body, expected) => {
    expect(tableRefusal(answer(status, body))).toEqual(expected);
  });

  it("reads Retry-After on a 429", () => {
    expect(
      tableRefusal(answer(429, { error: "slow", code: "RATE_LIMITED" }, { "retry-after": "3" }))
    ).toEqual({ kind: "rate_limited", retryAfter: 3 });
  });

  it("never copies db_detail or the server's message out", () => {
    const refusal = tableRefusal(
      answer(
        409,
        envelope("UPDATE_FK_VIOLATION", {
          constraint: "fk",
          db_detail: DB_DETAIL,
          message: DB_DETAIL,
        })
      )
    );
    expect(JSON.stringify(refusal)).not.toContain("424242");
  });

  it("reads a body whose known code has a malformed detail as unknown", () => {
    expect(tableRefusal(answer(409, { error: "x", code: "STALE_ROW", detail: "no" }))).toEqual({
      kind: "unknown",
    });
  });

  it("reads anything that is not an ApiError as unknown", () => {
    expect(tableRefusal(new Error("boom"))).toEqual({ kind: "unknown" });
  });

  it("types the codes from the generated enums", () => {
    const row: RowRefusalCode = "PK_MISMATCH";
    const value: ValueRefusalCode = "INVALID_VALUE";
    // @ts-expect-error a code outside the generated enum is refused
    const outside: RowRefusalCode = "ROW_EXPLODED";
    expect([row, value, outside]).toHaveLength(3);
  });
});
