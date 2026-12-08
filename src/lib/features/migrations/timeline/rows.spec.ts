import { QueryClient } from "@tanstack/svelte-query";
import { describe, expect, it } from "vitest";
import { workspace } from "#lib/api/index.ts";
import { migrationRow, timeline, timelinePage } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { migrationsKeys } from "../keys.ts";
import { isLoaded, nextOffset, patchPages, patchRow } from "./rows.svelte.ts";

// Phase 6 task 23 (D4, D7): paging appends in order; a patch writes one row and nothing else.

const ws = workspace("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
const pages = () => ({
  pages: [timelinePage(0, 100), timelinePage(100, 100)],
  pageParams: [0, 100],
});

describe("paging", () => {
  it("asks for the next offset while the last page was full, and stops on a short one", () => {
    expect(nextOffset(timelinePage(0, 100), [timelinePage(0, 100)])).toBe(100);
    expect(
      nextOffset(timelinePage(200, 100), [
        timelinePage(0, 100),
        timelinePage(100, 100),
        timelinePage(200, 100),
      ])
    ).toBeUndefined();
    expect(timeline).toHaveLength(230);
  });
});

describe("patchPages", () => {
  it("replaces the one row where it is loaded, keeping the order", () => {
    const updated = migrationRow(150, { execution_status: "applied", label: "Patched" });
    const next = patchPages(pages(), updated);
    const flat = next?.pages.flat() ?? [];
    expect(flat[149]?.label).toBe("Patched");
    expect(flat.map((row) => row.id)).toEqual(
      pages()
        .pages.flat()
        .map((row) => row.id)
    );
  });

  it("returns the same data for a row that is not loaded", () => {
    const data = pages();
    expect(patchPages(data, migrationRow(999))).toBe(data);
    expect(isLoaded(data, migrationRow(999).id)).toBe(false);
  });
});

describe("patchRow", () => {
  it("writes the row into every list of the connection and its own key, not another connection's", () => {
    const client = new QueryClient();
    const other = "55555555-5555-4555-8555-555555555555";
    client.setQueryData(migrationsKeys.list(ws, CONNECTION_ID), pages());
    client.setQueryData(migrationsKeys.list(ws, CONNECTION_ID, "orders"), pages());
    client.setQueryData(migrationsKeys.list(ws, other), pages());
    const updated = migrationRow(5, { label: "Patched" });
    patchRow(client, ws, CONNECTION_ID, updated);
    const label = (key: readonly unknown[]) =>
      (client.getQueryData(key) as ReturnType<typeof pages>).pages[0]?.[4]?.label;
    expect(label(migrationsKeys.list(ws, CONNECTION_ID))).toBe("Patched");
    expect(label(migrationsKeys.list(ws, CONNECTION_ID, "orders"))).toBe("Patched");
    expect(label(migrationsKeys.list(ws, other))).toBe("Migration 5");
    expect(client.getQueryData(migrationsKeys.row(ws, CONNECTION_ID, updated.id))).toEqual(updated);
  });
});
