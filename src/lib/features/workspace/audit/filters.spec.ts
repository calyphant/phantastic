import { describe, expect, it } from "vitest";
import type { AuditPage } from "#lib/api/index.ts";
import { AUDIT_MAX_ROWS, auditCapped, filtersOf, nextAuditOffset, searchOf } from "./filters.ts";

describe("audit filters in the URL", () => {
  it("reads only set filters and writes them back in a fixed order", () => {
    const filters = filtersOf(
      new URLSearchParams("since=2026-11-01T00:00:00.000Z&action=connection.create&actor_id=")
    );
    expect(filters).toEqual({ action: "connection.create", since: "2026-11-01T00:00:00.000Z" });
    expect(searchOf(filters)).toBe("?action=connection.create&since=2026-11-01T00%3A00%3A00.000Z");
  });

  it("writes nothing for no filters", () => {
    expect(searchOf({})).toBe("");
  });
});

describe("audit paging bound (C28)", () => {
  // Only the counts matter to paging, so the rows are placeholders.
  const rows = (n: number) => Array.from({ length: n }) as AuditPage["entries"];
  const full = { entries: rows(100), hasMore: true };
  const short = { entries: rows(30), hasMore: false };

  it("asks for the next offset while the last page was full", () => {
    expect(nextAuditOffset(full, [full, full])).toBe(200);
  });

  it("stops after a short page", () => {
    expect(nextAuditOffset(short, [full, short])).toBeUndefined();
    expect(auditCapped([full, short])).toBe(false);
  });

  it("stops at the row bound and says the list is capped", () => {
    const pages = Array.from({ length: AUDIT_MAX_ROWS / 100 }, () => full);
    expect(nextAuditOffset(full, pages)).toBeUndefined();
    expect(auditCapped(pages)).toBe(true);
  });
});
