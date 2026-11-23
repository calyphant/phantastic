import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, resetMock, test } from "./fixtures/session.ts";

// The shell at the three widths the plan names (task 99, restored in Phase 1 task 30) on the
// account area's real pages: a rail on a wide screen, a drawer at tablet width and below, no
// sideways scroll, and axe clean. The connection sidebar and the slide panel cases return with
// the connection pages (phase-1.md, "Deferred closures").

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

test.beforeEach(async ({ request }) => resetMock(request));

test.describe("at 1440 px", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the sidebar is a rail beside the page, with every Phase 1 page", async ({
    page,
    signedIn,
  }) => {
    void signedIn;
    await page.goto("/workspaces");
    const nav = page.getByRole("navigation", { name: "Main" });
    for (const name of [
      "Workspaces",
      "Notifications",
      "Profile",
      "Security",
      "Preferences",
      "API keys",
    ]) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(page.locator('[data-slot="sidebar"][data-state="expanded"]')).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  });

  test("the account menu has no staff link while the staff console has no page", async ({
    page,
    signedIn,
  }) => {
    void signedIn;
    await page.goto("/workspaces");
    await page.getByRole("button", { name: /Account menu/ }).click();
    await expect(page.getByRole("menuitem", { name: /Staff console/ })).toHaveCount(0);
  });
});

for (const width of [900, 390]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test("the sidebar is a drawer", async ({ page, signedIn }) => {
      void signedIn;
      await page.goto("/workspaces");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Workspaces" })
      ).toBeHidden();
      await expectNoSidewaysScroll(page);
      await expectAxeClean(page);

      await page.getByRole("button", { name: "Toggle sidebar" }).click();
      const drawer = page.getByRole("dialog", { name: "Navigation" });
      await expect(drawer.getByRole("link", { name: "Workspaces" })).toBeVisible();
      await expectAxeClean(page);
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
    });
  });
}
