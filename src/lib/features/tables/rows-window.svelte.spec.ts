import { delay } from "msw";
import type { QueryClient } from "@tanstack/svelte-query";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { workspace, type FetchRowsRequest } from "#lib/api/index.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { BIG_TOTAL, bigRow, CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { frame, handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { createInvalidator } from "#lib/features/realtime/invalidation.ts";
import { tablesKeys } from "./keys.ts";
import Fixture from "./rows-window.fixture.svelte";
import type { RowsWindow, WindowInput } from "./rows-window.svelte.ts";
import { MAX_PAGES } from "./paging.ts";

// Phase 4 tasks 23 and 27 (D4, D13, C28): the window over the 100,000-row `big` table.

const WS = workspaces.owner.id;
const ref = { connectionId: CONNECTION_ID, schema: "public", table: "big" };
const sortById = { sort: [{ column: "id", direction: "asc" as const }] };

interface Seen {
  offset: number;
  filters: unknown;
}

function serveBig(seen: Seen[], wait = 0) {
  worker.use(
    sessionFresh(),
    handle(
      op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
      async ({ request }) => {
        const body = (await request.json()) as FetchRowsRequest;
        seen.push({ offset: body.offset ?? 0, filters: body.filters ?? [] });
        if (wait) await delay(wait);
        const filtered = (body.filters ?? []).length > 0;
        const total = filtered ? 10 : BIG_TOTAL;
        const offset = body.offset ?? 0;
        const rows = [];
        for (let i = offset; i < Math.min(total, offset + (body.limit ?? 100)); i += 1) {
          rows.push(filtered ? { id: `f${i}`, label: "match" } : bigRow(i));
        }
        return {
          rows,
          total,
          limit: body.limit ?? 100,
          offset,
          columns: ["id", "label"],
          lock_keys: rows.map((r) => String(r.id)),
        };
      }
    )
  );
}

async function mount(initial: WindowInput) {
  let current = $state(initial);
  let win!: RowsWindow;
  let client!: QueryClient;
  await render(Fixture, {
    input: () => current,
    onready: (w: RowsWindow, c: QueryClient) => {
      win = w;
      client = c;
    },
  });
  const cachedPages = () =>
    client
      .getQueryCache()
      .findAll({ queryKey: tablesKeys.rowsOf(workspace(WS), CONNECTION_ID, "public", "big") })
      .length;
  return {
    get win() {
      return win;
    },
    get client() {
      return client;
    },
    cachedPages,
    set(next: Partial<WindowInput>) {
      current = { ...current, ...next };
    },
  };
}

const input: WindowInput = { workspaceId: WS, ref, shape: sortById };

describe("createRowsWindow", () => {
  it("scrolls 100,000 rows end to end and back holding at most 10 pages", async () => {
    const seen: Seen[] = [];
    serveBig(seen);
    const view = await mount(input);
    await expect.element(page.getByTestId("total")).toHaveTextContent("100000");
    let most = 0;
    for (let start = 0; start < BIG_TOTAL; start += 2_500) {
      view.win.want(start, start + 40);
      await expect.poll(() => view.win.rowAt(start)?.row.id).toBe(String(start + 1));
      most = Math.max(most, view.cachedPages(), view.win.pages.length);
    }
    view.win.want(BIG_TOTAL - 40, BIG_TOTAL - 1);
    await expect.poll(() => view.win.rowAt(BIG_TOTAL - 1)?.row.id).toBe("100000");
    expect(view.win.rowAt(BIG_TOTAL - 1)?.lockKey).toBe("100000");
    view.win.want(0, 40);
    await expect.poll(() => view.win.rowAt(0)?.row.id).toBe("1");
    most = Math.max(most, view.cachedPages());
    expect(most).toBeLessThanOrEqual(MAX_PAGES);
    expect(most).toBeGreaterThan(1);
    // A page dropped from the window is read again when it comes back.
    expect(seen.filter((s) => s.offset === 0).length).toBeGreaterThanOrEqual(2);
  });

  it("drops every page of the old filter when the filter changes during a fetch", async () => {
    const seen: Seen[] = [];
    serveBig(seen, 200);
    const view = await mount(input);
    await expect.element(page.getByTestId("total")).toHaveTextContent("100000");
    view.win.want(5_000, 5_040);
    await expect.poll(() => seen.some((s) => s.offset === 5_000)).toBe(true);
    // The filter changes while the page at 5,000 is still on its way.
    view.set({
      shape: { ...sortById, filters: [{ column: "label", operator: "eq", value: "x" }] },
    });
    await expect.element(page.getByTestId("total")).toHaveTextContent("10");
    await delay(300);
    expect(view.win.pages).toEqual([0]);
    expect(view.cachedPages()).toBe(1);
    expect(view.win.rowAt(0)?.row.id).toBe("f0");
    expect(view.win.rowAt(5_000)).toBeUndefined();
  });

  it("refetches the held pages once on table_rows_changed, and not on a lock frame", async () => {
    const seen: Seen[] = [];
    serveBig(seen);
    const view = await mount(input);
    await expect.element(page.getByTestId("total")).toHaveTextContent("100000");
    const before = seen.length;
    const invalidator = createInvalidator(view.client, WS);
    const named = {
      connection_id: CONNECTION_ID,
      schema_name: "public",
      table_name: "big",
      workspace_id: WS,
      entity_id: "big",
    };
    invalidator.event("table_rows_changed", frame("table_rows_changed", named));
    invalidator.event("table_rows_changed", frame("table_rows_changed", named));
    invalidator.event("row_lock_released", frame("row_lock_released", { ...named, pk_value: "1" }));
    await expect.poll(() => seen.length).toBe(before + 1);
    await delay(400);
    expect(seen.length).toBe(before + 1);
    invalidator.dispose();
  });

  it("refetches once on window focus and Refresh inside 250 ms", async () => {
    const seen: Seen[] = [];
    serveBig(seen);
    const view = await mount(input);
    await expect.element(page.getByTestId("total")).toHaveTextContent("100000");
    const before = seen.length;
    window.dispatchEvent(new Event("focus"));
    view.win.refresh();
    await expect.poll(() => seen.length).toBe(before + 1);
    await delay(400);
    expect(seen.length).toBe(before + 1);
  });
});
