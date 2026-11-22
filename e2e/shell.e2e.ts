import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { readOnlyConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expect, test } from "./fixtures/session.ts";

// The shell at the three widths the plan names (task 99): a rail on a wide screen, a drawer at
// tablet width and below, the connection's sidebar once inside one, the panel as a bottom sheet on
// a phone, no sideways scroll, and axe clean throughout.

const OWNER = workspaces.owner.id;
const CONNECTIONS = `/w/${OWNER}/connections`;
const CONNECTION = `/w/${OWNER}/c/${readOnlyConnection.id}`;

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function expectAxeClean(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const found = violations.flatMap((violation) =>
    violation.nodes.map(
      (node) => `${violation.id}: ${node.target.join(" ")}: ${node.failureSummary ?? ""}`
    )
  );
  expect(found).toEqual([]);
}

test.describe("at 1440 px", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the sidebar is a rail beside the page", async ({ page, signedIn }) => {
    void signedIn;
    await page.goto(CONNECTIONS);
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Connections" })).toBeVisible();
    await expect(page.locator('[data-slot="sidebar"][data-state="expanded"]')).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });

  test("the panel docks beside the page", async ({ page, signedIn }) => {
    void signedIn;
    await page.goto(CONNECTIONS);
    await page.getByRole("button", { name: "Open details" }).click();
    const aside = page.getByRole("complementary", { name: "Stub details" });
    await expect(aside).toBeVisible();
    await expect(aside.getByRole("heading", { name: "Stub details" })).toBeFocused();
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });

  test("entering a connection swaps the sidebar to the connection", async ({ page, signedIn }) => {
    void signedIn;
    await page.goto(CONNECTIONS);
    const sidebar = page.locator('[data-slot="sidebar"]');
    await expect(sidebar.getByRole("link", { name: "Back to workspace" })).toHaveCount(0);
    await page.goto(CONNECTION);
    await expect(sidebar.getByRole("link", { name: "Back to workspace" })).toBeVisible();
    await expect(sidebar.getByText(readOnlyConnection.name, { exact: true })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Connections" })
    ).toHaveCount(0);
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });
});

for (const width of [900, 390]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test("the sidebar is a drawer", async ({ page, signedIn }) => {
      void signedIn;
      await page.goto(CONNECTIONS);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Connections" })
      ).toBeHidden();
      await expectNoSidewaysScroll(page);
      await expectAxeClean(page);

      await page.getByRole("button", { name: "Toggle sidebar" }).click();
      const drawer = page.getByRole("dialog", { name: "Navigation" });
      await expect(drawer.getByRole("link", { name: "Connections" })).toBeVisible();
      await expectAxeClean(page);
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
    });
  });
}

test.describe("at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the panel is a bottom sheet", async ({ page, signedIn }) => {
    void signedIn;
    await page.goto(CONNECTIONS);
    await page.getByRole("button", { name: "Open details" }).click();
    const sheet = page.getByRole("dialog", { name: "Stub details" });
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute("data-side", "bottom");
    await expect
      .poll(async () => {
        const box = await sheet.boundingBox();
        return box ? Math.round(box.y + box.height) : null;
      })
      .toBe(844);
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });
});
