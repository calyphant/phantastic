import "../../../routes/layout.css";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { FetchRowsRequest } from "#lib/api/index.ts";
import { answerRows, gridInput } from "#lib/testing/api/fixtures/grid.ts";
import { teamLimits } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import { serveTable, unmountEditor } from "#lib/testing/api/table-server.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./editor.fixture.svelte";

// Phase 4 task 59 (D22): the export menu's windows, from the table's row count and the plan's cap,
// and no menu for a share-link guest. The menu sits at the right of the toolbar, so the frame is a
// desktop's, with the stylesheet that layers menus above the grid.

afterEach(async () => {
  await unmountEditor();
  await page.viewport(414, 896);
});
beforeEach(async () => {
  await page.viewport(1280, 800);
});

/** The table's whole count (the menu's `limit: 1` read) and the plan's cap. */
function serve(total: number | (() => number), cap: number | null) {
  const count = typeof total === "number" ? () => total : total;
  serveTable("users");
  worker.use(
    handle(
      op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
      async ({ request }) => {
        const body = (await request.json()) as FetchRowsRequest;
        return body.limit === 1
          ? { ...answerRows("users", body), total: count() }
          : answerRows("users", body);
      }
    ),
    handle(op.limitsApiV1BillingLimitsWorkspaceIdGet, () =>
      cap === null
        ? problem(503, { code: "UNAVAILABLE" })
        : { ...teamLimits, limits: { ...teamLimits.limits, export_max_rows: cap } }
    )
  );
}

const mount = (overrides: Parameters<typeof gridInput>[1] = {}) =>
  render(Fixture, { input: () => gridInput("users", overrides) });

async function openMenu() {
  await expect.element(page.getByRole("grid", { name: /^Rows of / })).toBeVisible();
  await page.getByTestId("export-menu").click();
  await expect.element(page.getByRole("menu")).toBeVisible();
}

/** Opening animations done, so contrast is measured on the menu as it stays on screen. */
const settled = () => Promise.all(document.getAnimations().map((animation) => animation.finished));

const hrefOf = (testId: string, index = 0) =>
  new URL((page.getByTestId(testId).elements()[index] as HTMLAnchorElement).href);

describe("the export menu (task 59)", () => {
  it("offers one whole file per format when the table fits the cap", async () => {
    serve(3, 100_000);
    await mount();
    await openMenu();
    await expect.element(page.getByTestId("export-csv")).toBeVisible();
    const csv = hrefOf("export-csv");
    expect(csv.pathname).toMatch(/\/tables\/public\/users\/export\/csv$/);
    expect(Object.fromEntries(csv.searchParams)).toEqual({
      offset: "0",
      limit: "100000",
      whole: "1",
    });
    expect(page.getByTestId("export-json").element().getAttribute("download")).toBe("users.json");
    await expect
      .element(page.getByRole("menu"))
      .toHaveTextContent("filters and sort are not applied");
    await settled();
    await expectNoAxeViolations(document.body);
  });

  it("splits a larger table into windows with exact ranges and file names", async () => {
    serve(25_000, 10_000);
    await mount();
    await openMenu();
    const links = page.getByTestId("export-csv-window");
    await expect.element(links.first()).toBeVisible();
    expect(links.elements().map((a) => a.textContent?.trim())).toEqual([
      "Rows 1 to 10,000",
      "Rows 10,001 to 20,000",
      "Rows 20,001 to 25,000",
    ]);
    expect(Object.fromEntries(hrefOf("export-csv-window", 2).searchParams)).toEqual({
      offset: "20000",
      limit: "10000",
      to: "25000",
    });
    expect(links.elements()[2].getAttribute("download")).toBe("users_20001-25000.csv");
    await expect.element(page.getByTestId("export-windows-note")).toBeVisible();
  });

  it("offers only the first window when the plan's cap cannot be read", async () => {
    serve(25_000, null);
    await mount();
    await openMenu();
    await expect.element(page.getByTestId("export-partial")).toBeVisible();
    await expect.element(page.getByTestId("export-csv")).toHaveTextContent("Rows 1 to 10,000");
  });

  it("reads the count again on each opening, so a table grown past the cap gets windows", async () => {
    let total = 3;
    serve(() => total, 10);
    await mount();
    await openMenu();
    await expect.element(page.getByTestId("export-csv")).toHaveAttribute("download", "users.csv");
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    // Rows were added well inside the count's 30 second cache.
    total = 25;
    await openMenu();
    const links = page.getByTestId("export-csv-window");
    await expect.element(links.first()).toBeVisible();
    expect(links.elements()).toHaveLength(3);
    await expect.element(page.getByTestId("export-csv")).not.toBeInTheDocument();
  });

  it("is not there for a share-link guest", async () => {
    serve(3, 100_000);
    await mount({ role: null, guest: true });
    await expect.element(page.getByRole("grid", { name: /^Rows of / })).toBeVisible();
    await expect.element(page.getByTestId("export-menu")).not.toBeInTheDocument();
  });
});
