import type { QueryClient } from "@tanstack/svelte-query";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { workspace, type FetchRowsRequest } from "#lib/api/index.ts";
import { answerRows, gridInput } from "#lib/testing/api/fixtures/grid.ts";
import {
  BIG_TOTAL,
  CONNECTION_ID,
  displayColumns,
  sensitiveColumns,
} from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { tablesKeys } from "../keys.ts";
import { MAX_PAGES } from "../paging.ts";
import Fixture from "./grid.fixture.svelte";
import type { GridState } from "./grid-state.svelte.ts";

// Phase 4 task 28 (C28): the 100,000-row `big` table through the real grid. The DOM never holds
// 100 rows and the cache never 10 pages, at any scroll position.

const cachePages = (client: QueryClient) =>
  client.getQueryCache().findAll({
    queryKey: tablesKeys.rowsOf(workspace(workspaces.owner.id), CONNECTION_ID, "public", "big"),
  }).length;

describe("grid read of 100,000 rows", () => {
  it("scrolls to the end and back, sorts, filters and clears within the bounds", async () => {
    worker.use(
      sessionFresh(),
      handle(
        op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
        async ({ request }) => answerRows("big", (await request.json()) as FetchRowsRequest)
      ),
      handle(op.listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet, () => ({
        locks: [],
      })),
      handle(
        op.getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet,
        () => sensitiveColumns
      ),
      handle(
        op.getDisplayColumnsEndpointApiV1TablesConnectionIdDisplayColumnsGet,
        () => displayColumns
      )
    );
    let state!: GridState;
    const screen = await render(Fixture, {
      input: () => gridInput("big"),
      onready: (g: GridState) => (state = g),
    });
    const grid = page.getByRole("grid", { name: "Rows of public.big" });
    await expect.element(grid).toHaveAttribute("aria-rowcount", String(BIG_TOTAL + 1));
    const scroller = (grid.element() as HTMLElement).parentElement as HTMLElement;
    const client = state.queryClient;

    let mostRows = 0;
    let mostPages = 0;
    const check = () => {
      mostRows = Math.max(
        mostRows,
        screen.container.querySelectorAll('[role="row"][aria-rowindex]').length
      );
      mostPages = Math.max(mostPages, cachePages(client));
    };

    // To the end in steps, as a fast scroll would, then straight back to the top.
    for (let step = 1; step <= 10; step += 1) {
      scroller.scrollTop = (scroller.scrollHeight * step) / 10;
      scroller.dispatchEvent(new Event("scroll"));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      check();
    }
    await expect.element(page.getByText("Row 100000", { exact: true })).toBeVisible();
    check();
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event("scroll"));
    await expect.element(page.getByText("Row 1", { exact: true })).toBeVisible();
    check();

    // Sort by label, descending: the key is the tie-break.
    // Each sort reads the window again, so the second click waits for the grid to come back.
    await page.getByRole("columnheader", { name: /^label/ }).click();
    await expect.poll(() => state.sort).toEqual({ column: "label", direction: "asc" });
    await expect
      .element(page.getByRole("columnheader", { name: /^label/ }))
      .toHaveAttribute("aria-sort", "ascending");
    await page.getByRole("columnheader", { name: /^label/ }).click();
    await expect.poll(() => state.sort).toEqual({ column: "label", direction: "desc" });
    check();

    // A filter that matches nothing says so, and clearing it brings the rows back.
    state.filters = [{ column: "label", operator: "eq", value: "none" }];
    await expect.element(page.getByText("No rows match")).toBeVisible();
    check();
    await page.getByRole("button", { name: "Clear filters" }).first().click();
    await expect.element(grid).toHaveAttribute("aria-rowcount", String(BIG_TOTAL + 1));
    check();

    expect(mostRows).toBeGreaterThan(0);
    expect(mostRows).toBeLessThan(100);
    expect(mostPages).toBeGreaterThan(1);
    expect(mostPages).toBeLessThanOrEqual(MAX_PAGES);
  });
});
