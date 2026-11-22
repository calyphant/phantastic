import { describe, expect, it } from "vitest";
import type { NotificationPage } from "#lib/api/index.ts";
import { notificationRows } from "#lib/testing/api/fixtures/account.ts";
import { lookOf, safeHref } from "./kinds.ts";
import { nextOffset, requestFor, rowsFor } from "./queries.ts";

const rows = notificationRows();
const page = (items = rows.slice(0, 50), hasMore: boolean | null = true): NotificationPage => ({
  items,
  total: 120,
  hasMore,
});

describe("safeHref (task 43)", () => {
  it.each([
    ["/account/profile?from=1", "/account/profile?from=1"],
    ["/w/abc#x", "/w/abc#x"],
    ["https://evil.test/phish", null],
    ["//evil.test", null],
    ["/\\evil.test", null],
    ["javascript:alert(1)", null],
    ["/ok\u0000", null],
    [null, null],
    ["", null],
  ])("%j gives %j", (input, expected) => {
    expect(safeHref(input)).toBe(expected);
  });
});

describe("lookOf (task 39)", () => {
  it("falls back to a neutral look for a kind from a newer server", () => {
    expect(lookOf("quantum_flux_detected").tone).toBe("neutral");
    expect(lookOf("backup_failed").tone).toBe("danger");
  });
});

describe("tabs and paging (task 38, D8)", () => {
  it("asks for the right rows per tab", () => {
    const base = { workspaceId: null, kind: null };
    expect(requestFor({ tab: "unread", ...base })).toMatchObject({
      unread_only: true,
      include_deleted: false,
    });
    expect(requestFor({ tab: "archive", ...base })).toMatchObject({ include_deleted: true });
    expect(requestFor({ tab: "pinned", ...base })).toMatchObject({
      unread_only: false,
      include_deleted: false,
    });
  });

  it("keeps archived rows only in the archive and pinned rows only in pinned", () => {
    expect(rowsFor("archive", rows).every((n) => n.deleted_at !== null)).toBe(true);
    expect(rowsFor("archive", rows)).toHaveLength(10);
    expect(rowsFor("pinned", rows).map((n) => n.id)).toEqual(["n-000", "n-001", "n-002"]);
    expect(rowsFor("all", rows).some((n) => n.deleted_at !== null)).toBe(false);
  });

  it("pages by offset until hasMore is false", () => {
    expect(nextOffset("all", page(), 0)).toBe(50);
    expect(nextOffset("all", page(rows.slice(100), false), 100)).toBeUndefined();
  });

  it("without the header, pages until an empty page", () => {
    expect(nextOffset("all", page(rows.slice(0, 50), null), 0)).toBe(50);
    expect(nextOffset("all", page([], null), 120)).toBeUndefined();
  });

  it("stops the pinned tab at the first unpinned row", () => {
    expect(nextOffset("pinned", page(rows.slice(0, 3)), 0)).toBe(3);
    expect(nextOffset("pinned", page(rows.slice(0, 50)), 0)).toBeUndefined();
  });
});
