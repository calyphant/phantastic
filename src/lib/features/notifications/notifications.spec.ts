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
  it("asks the API for each tab's own rows", () => {
    const base = { workspaceId: null, kind: null };
    expect(requestFor({ tab: "all", ...base })).toMatchObject({ deleted: "exclude" });
    expect(requestFor({ tab: "all", ...base })).not.toHaveProperty("pinned");
    expect(requestFor({ tab: "unread", ...base })).toMatchObject({
      deleted: "exclude",
      unread_only: true,
    });
    expect(requestFor({ tab: "pinned", ...base })).toMatchObject({
      deleted: "exclude",
      pinned: true,
    });
    expect(requestFor({ tab: "archive", ...base })).toEqual({
      workspace_id: null,
      kind: null,
      limit: 50,
      deleted: "only",
      sort: "deleted_at",
      direction: "desc",
      pinned_first: false,
    });
    for (const tab of ["all", "unread", "pinned", "archive"] as const) {
      expect(requestFor({ tab, ...base })).not.toHaveProperty("include_deleted");
    }
  });

  it("carries the workspace and kind filters on every tab", () => {
    expect(requestFor({ tab: "pinned", workspaceId: "w1", kind: "backup_failed" })).toMatchObject({
      workspace_id: "w1",
      kind: "backup_failed",
    });
  });

  it("hides a cached row that an action moved out of its tab", () => {
    expect(rowsFor("archive", rows).every((n) => n.deleted_at !== null)).toBe(true);
    expect(rowsFor("archive", rows)).toHaveLength(10);
    expect(rowsFor("pinned", rows).map((n) => n.id)).toEqual(["n-000", "n-001", "n-002"]);
    expect(rowsFor("all", rows).some((n) => n.deleted_at !== null)).toBe(false);
    const unread = rowsFor("unread", rows);
    expect(unread.length).toBeGreaterThan(0);
    expect(unread.every((n) => !n.read && n.deleted_at === null)).toBe(true);
    // A row marked read in the cache leaves the Unread tab before the list is read again.
    const marked = rows.map((n) => (n.id === unread[0]!.id ? { ...n, read: true } : n));
    expect(rowsFor("unread", marked).some((n) => n.id === unread[0]!.id)).toBe(false);
  });

  it("pages by offset until hasMore is false", () => {
    expect(nextOffset(page(), 0)).toBe(50);
    expect(nextOffset(page(rows.slice(100), false), 100)).toBeUndefined();
  });

  it("without the header, pages until an empty page", () => {
    expect(nextOffset(page(rows.slice(0, 50), null), 0)).toBe(50);
    expect(nextOffset(page([], null), 120)).toBeUndefined();
  });
});
