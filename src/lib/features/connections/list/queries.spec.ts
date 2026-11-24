import { describe, expect, it } from "vitest";
import type { ConnectionPage } from "#lib/api/index.ts";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { flatten, nextOffset } from "./queries.ts";

const page = (count: number, total: number, start = 0): ConnectionPage => ({
  items: Array.from({ length: count }, (_, i) => ({
    ...readWriteConnection,
    id: `id-${start + i}`,
  })),
  total,
  limit: 100,
  offset: start,
});

describe("connections paging", () => {
  it("asks for more while fewer than total are loaded", () => {
    const first = page(100, 130);
    expect(nextOffset(first, [first])).toBe(100);
    const second = page(30, 130, 100);
    expect(nextOffset(second, [first, second])).toBeUndefined();
  });

  it("stops on an empty page even when total says more", () => {
    const first = page(100, 130);
    const empty = page(0, 130, 100);
    expect(nextOffset(empty, [first, empty])).toBeUndefined();
  });

  it("flattens pages and drops a repeat that moved between pages", () => {
    const first = page(2, 3);
    const second = page(2, 3, 1);
    expect(flatten([first, second]).map((c) => c.id)).toEqual(["id-0", "id-1", "id-2"]);
  });
});
