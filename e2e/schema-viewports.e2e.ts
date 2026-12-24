import type { Page } from "@playwright/test";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 5 task 107: every Schema page and an editor at a phone, a tablet and a desktop width,
// with axe clean, no sideways scroll, the editor as a bottom sheet on the phone, and a change
// previewed with the keyboard alone.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const base = `/w/${WS}/c/${CONN}`;
const SHOTS = process.env.SCHEMA_SHOTS;

test.beforeEach(async ({ request }) => resetMock(request));

/** The shell's one panel: a bottom sheet (a dialog) on a phone, a side panel otherwise. */
const editor = (page: Page, width: number) =>
  width === 390 ? page.getByRole("dialog") : page.getByRole("complementary");

async function settled(page: Page) {
  await expectAxeClean(page);
  await expectNoSidewaysScroll(page);
}

for (const width of [390, 900, 1440]) {
  test(`fits ${width} px: the Schema pages read clean and an editor works by keyboard`, async ({
    page,
    signedIn,
  }) => {
    // The tour plus the keyboard loop needs more than the 30 s default: the twelve axe runs
    // alone take ~29 s on a loaded machine, and the loop needs seven Tabs through toPass's
    // growing intervals to reach Preview from the Column name field. The tab order itself is
    // correct; without this budget the test timeout fires first and the loop never gets there.
    test.setTimeout(60_000);
    void signedIn;
    await page.setViewportSize({ width, height: 900 });

    await page.goto(`${base}/schema/public`);
    await expect(page.getByRole("grid", { name: "Tables and views in public" })).toBeVisible();
    await settled(page);
    await page.goto(`${base}/schema/public?view=access`);
    await expect(page.getByTestId("access-matrix")).toBeVisible();
    await settled(page);

    await page.goto(`${base}/schema/public/tables/users`);
    await expect(page.getByTestId("columns-table")).toBeVisible();
    await settled(page);
    for (const tab of ["Indexes", "Constraints", "Relationships", "Security", "Triggers"]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      await settled(page);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/v${width}-table.png`, fullPage: true });

    for (const path of ["types", "sequences", "compare"]) {
      await page.goto(`${base}/schema/public/${path}`);
      await expect(page.locator("html[data-hydrated]")).toBeAttached();
      await expect(page.getByRole("main")).toBeVisible();
      await settled(page);
    }
    await page.goto(`${base}/extensions`);
    await expect(page.getByTestId("extensions-table")).toBeVisible();
    await settled(page);

    // An editor, opened and filled from the keyboard: its fields and Preview are in the tab order.
    await page.goto(`${base}/schema/public/tables/users`);
    await page.getByTestId("add-column").focus();
    await page.keyboard.press("Enter");
    const panel = editor(page, width);
    await expect(panel.getByLabel("Column name")).toBeVisible();
    if (width === 390) {
      await expect(page.locator('[data-slot="sheet-content"][data-side="bottom"]')).toBeVisible();
    }
    await panel.getByLabel("Column name").focus();
    await page.keyboard.type("nickname");
    const preview = panel.getByRole("button", { name: "Preview change" });
    // Tab forward until Preview has focus; a control out of the tab order would never get there.
    await expect(async () => {
      await page.keyboard.press("Tab");
      await expect(preview).toBeFocused({ timeout: 100 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.press("Enter");
    await expect(panel).toContainText("ADD COLUMN nickname");
    await settled(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/v${width}-editor.png`, fullPage: true });
    await page.keyboard.press("Escape");
  });
}
