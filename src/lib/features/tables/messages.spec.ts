import { describe, expect, it } from "vitest";
import type { TableRefusal, TableRefusalKind } from "#lib/api/index.ts";
import type { GridBlocker } from "#lib/domain/tables/grid.ts";
import { NOTICES } from "#lib/notices.ts";
import { otherHolder } from "#lib/testing/api/fixtures/tables.ts";
import { blockerMessage, refusalMessage } from "./messages";

// Phase 4 task 13: every refusal kind and blocker has words, and none of them is a raw code.

const constraint = (
  code: Extract<TableRefusal, { kind: "constraint" }>["detail"]["code"]
): Extract<TableRefusal, { kind: "constraint" }> => ({
  kind: "constraint",
  detail: { code, message: "m", table: "orders", constraint: "qty_positive", columns: ["qty"] },
});

/** One example per kind; the `satisfies` makes a kind added to the union fail here. */
const EXAMPLES = {
  constraint: constraint("CHECK_VIOLATION"),
  invalid_value: { kind: "invalid_value", column: "age", expected: "an integer" },
  unknown_column: { kind: "unknown_column", column: "gone" },
  not_writable: { kind: "not_writable", column: "email_upper" },
  masked_write: { kind: "masked_write", column: "ssn" },
  sensitive_query: { kind: "sensitive_query", column: "ssn" },
  invalid_default: { kind: "invalid_default", column: "status" },
  pk_mismatch: { kind: "pk_mismatch", expectedColumns: ["id"] },
  no_primary_key: { kind: "no_primary_key" },
  stale_schema: { kind: "stale_schema" },
  confirmation_required: { kind: "confirmation_required" },
  row_locked: { kind: "row_locked", holder: otherHolder, ttl: 21 },
  stale_row: { kind: "stale_row", conflicts: [] },
  foreign_key: { kind: "foreign_key", code: "FK_VIOLATION", constraint: "fk", column: null },
  insufficient_role: { kind: "insufficient_role" },
  read_only_connection: { kind: "read_only_connection" },
  access_unverified: { kind: "access_unverified" },
  missing_grant: { kind: "missing_grant" },
  rls_violation: { kind: "rls_violation" },
  too_large: { kind: "too_large" },
  rate_limited: { kind: "rate_limited", retryAfter: 3 },
  unavailable: { kind: "unavailable" },
  not_found: { kind: "not_found" },
  unknown: { kind: "unknown" },
} as const satisfies { [K in TableRefusalKind]: Extract<TableRefusal, { kind: K }> };

const looksLikeCode = /\b[A-Z]{3,}_[A-Z_]+\b/;

describe("refusalMessage", () => {
  it.each(Object.values(EXAMPLES))("words $kind", (refusal) => {
    const text = refusalMessage(refusal as TableRefusal);
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toMatch(looksLikeCode);
  });

  it.each([
    "CHECK_VIOLATION",
    "NOT_NULL_VIOLATION",
    "VALUE_TOO_LONG",
    "UNIQUE_VIOLATION",
    "EXCLUSION_VIOLATION",
    "VALUE_OUT_OF_RANGE",
    "INVALID_INPUT_SYNTAX",
  ] as const)("words the constraint code %s", (code) => {
    expect(refusalMessage(constraint(code))).not.toMatch(looksLikeCode);
  });

  it.each([
    "FK_VIOLATION",
    "INSERT_FK_VIOLATION",
    "UPDATE_FK_VIOLATION",
    "FK_DELETE_BLOCKED",
  ] as const)("words the foreign key code %s with its constraint", (code) => {
    expect(
      refusalMessage({ kind: "foreign_key", code, constraint: "line_items_buyer_fk", column: null })
    ).toContain("line_items_buyer_fk");
  });

  it("says who holds a row and for how long, or that a member does", () => {
    expect(refusalMessage(EXAMPLES.row_locked)).toBe(
      "grace@example.com is editing this row (about 21 s left)."
    );
    expect(refusalMessage({ kind: "row_locked", holder: null, ttl: null })).toBe(
      "Another member is editing this row."
    );
  });

  it("names a domain check by its domain", () => {
    expect(
      refusalMessage({
        kind: "constraint",
        detail: {
          code: "CHECK_VIOLATION",
          message: "m",
          table: "t",
          columns: null,
          domain: "posint",
        },
      })
    ).toContain("posint");
  });
});

describe("blockerMessage", () => {
  const blockers: GridBlocker[] = [
    { reason: "structure_unknown" },
    { reason: "no_primary_key" },
    { reason: "masked_key" },
    { reason: "not_updatable" },
    { reason: "access", blocker: { code: "guest", label: "Guest", message: "Guests read only." } },
    { reason: "access", blocker: { code: "role_required", label: "Needs Editor" } },
  ];
  it.each(blockers)("words $reason", (blocker) => {
    expect(blockerMessage(blocker).length).toBeGreaterThan(0);
  });
});

describe("notices", () => {
  it("has the three table notices", () => {
    for (const code of ["table_not_found", "export_failed", "export_rate_limited"] as const) {
      expect(NOTICES[code]()).not.toMatch(looksLikeCode);
    }
  });
});
