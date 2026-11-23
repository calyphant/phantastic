import { describe, expect, it } from "vitest";
import { conformance } from "./conformance.ts";

// The security page's non-conforming lists (task 41, D12) are read from one page of connections.
// A page that is not the whole list must never be reported as "every connection conforms" (C43).

const page = (items: { id: string; ok: boolean }[], total: number) => ({ items, total });
const fails = (c: { ok: boolean }) => !c.ok;

describe("conformance", () => {
  it("is complete and all-conforming when the page is the whole list", () => {
    expect(conformance(page([{ id: "a", ok: true }], 1), fails)).toEqual({
      failing: [],
      checked: 1,
      total: 1,
      complete: true,
    });
  });

  it("lists the failing connections it read", () => {
    const result = conformance(
      page(
        [
          { id: "a", ok: true },
          { id: "b", ok: false },
        ],
        2
      ),
      fails
    );
    expect(result.failing.map((c) => c.id)).toEqual(["b"]);
    expect(result.complete).toBe(true);
  });

  it("is incomplete when the API holds more connections than the page", () => {
    const result = conformance(page([{ id: "a", ok: true }], 150), fails);
    expect(result).toMatchObject({ failing: [], checked: 1, total: 150, complete: false });
  });
});
