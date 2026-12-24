import { beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { SERIES, seriesTree } from "#lib/testing/api/fixtures/migrations.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./branch-list.fixture.svelte";

// Phase 6 task 58 (D23, D24): the list is the tree's order with counts and last activity, the
// inactive branches badged (never dimmed: `opacity-50` on the row drops its text below the
// contrast floor, which the promotion e2e caught), the "N not shown" count, and every row
// reachable by keyboard.

beforeEach(async () => {
  await page.viewport(1440, 900);
});

describe("the list (task 58)", () => {
  it("is in the tree's order, with counts, activity and badged inactive branches", async () => {
    const screen = await render(Fixture, { tree: seriesTree });
    const labels = page
      .getByTestId(/^branch-list-row-/)
      .elements()
      .map((element) => element.textContent?.trim().split(/\s+/)[0]);
    expect(labels).toEqual(["main", "billing-v2", "spike-search", "feature-x"]);
    await expect
      .element(page.getByTestId(`branch-list-row-${SERIES.billing.id}`))
      .toHaveTextContent("10 pending");
    await expect
      .element(page.getByTestId(`branch-list-row-${SERIES.billing.id}`))
      .toHaveTextContent("Last activity");
    // The state is the badge's word, not dimmed text: dimming fails the contrast floor.
    await expect
      .element(page.getByTestId(`branch-list-row-${SERIES.archived.id}`))
      .toHaveTextContent("Archived");
    await expect
      .element(page.getByTestId(`branch-list-row-${SERIES.main.id}`))
      .toHaveTextContent("Active");
    await expectNoAxeViolations(screen.container);
  });

  it("says how many branches are not shown", async () => {
    await render(Fixture, { tree: { ...seriesTree, total: 520 } });
    await expect
      .element(page.getByTestId("branch-list-hidden"))
      .toHaveTextContent("and 516 more not shown");
  });

  it("is reachable by keyboard: Tab moves through the rows, Enter opens one", async () => {
    await render(Fixture, { tree: seriesTree });
    await userEvent.keyboard("{Tab}");
    await expect.element(page.getByTestId(`branch-list-row-${SERIES.main.id}`)).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect.element(page.getByTestId(`branch-list-row-${SERIES.billing.id}`)).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByTestId("list-selected")).toHaveTextContent(SERIES.billing.id);
  });
});
