import type { Page } from "@playwright/test";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 5 tasks 35 and 88: the Structure panel beside the grid, its nested editors, and Open in
// Schema.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const gridPath = (table: string) => `/w/${WS}/c/${CONN}/tables/public/${table}`;
const SHOTS = process.env.SCHEMA_SHOTS;

test.beforeEach(async ({ request }) => resetMock(request));

const panel = (page: Page) => page.getByRole("complementary", { name: /^Structure of / });

async function openStructure(page: Page, table = "users") {
  await page.goto(gridPath(table));
  await page.getByTestId("structure-open").click();
  await expect(panel(page)).toBeVisible();
  await expect(page.getByTestId("structure-open")).toHaveAttribute("aria-pressed", "true");
}

test("opens the table's structure beside the grid, tab by tab, leaving the URL alone", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStructure(page, "orders");
  const side = panel(page);
  await expect(side.getByTestId("columns-table")).toBeVisible();
  // The grid's own controls stay usable beside it.
  await expect(page.getByRole("button", { name: "New row" })).toBeEnabled();
  await expect(side.getByTestId("structure-open-in-schema")).toHaveAttribute(
    "href",
    `/w/${WS}/c/${CONN}/schema/public/tables/orders`
  );
  await expectAxeClean(page);
  if (SHOTS)
    await page.screenshot({
      path: `${SHOTS}/22-structure-panel.png`,
      fullPage: true,
      animations: "disabled",
    });

  for (const [tab, shot] of [
    ["Indexes", "22b-structure-indexes"],
    ["Relationships", "22c-structure-relationships"],
    ["Security", "22d-structure-security"],
    ["Definition", "22e-structure-definition"],
  ] as const) {
    await side.getByRole("tab", { name: tab }).click();
    await expect(side.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
    if (SHOTS)
      await page.screenshot({
        path: `${SHOTS}/${shot}.png`,
        fullPage: true,
        animations: "disabled",
      });
  }
  await expect(page).toHaveURL(new RegExp(`${gridPath("orders")}$`));

  // Closed and opened again, it keeps the tab it showed.
  await side.getByRole("button", { name: "Close panel" }).click();
  await expect(side).toHaveCount(0);
  await expect(page.getByTestId("structure-open")).toBeFocused();
  await page.getByTestId("structure-open").click();
  await expect(panel(page).getByRole("tab", { name: "Definition" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
});

test("adds a column from the panel, and the editor gives way back to the tabs", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStructure(page);
  const side = panel(page);
  await side.getByTestId("add-column").click();
  const editor = side.getByTestId("structure-editor");
  await expect(editor.getByRole("heading", { name: "Add column" })).toBeVisible();
  await expect(side.getByTestId("structure-back")).toBeFocused();
  await expect(side.getByTestId("structure-tabs")).toBeHidden();
  await editor.getByLabel("Column name").fill("last_seen_at");
  await editor.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "timestamptz", exact: true }).click();
  await editor.getByRole("button", { name: "Preview change" }).click();
  await expect(editor).toContainText("ADD COLUMN last_seen_at timestamptz");
  await expectAxeClean(page);
  if (SHOTS) {
    await page.screenshot({
      path: `${SHOTS}/23-structure-add-column.png`,
      fullPage: true,
      animations: "disabled",
    });
  }
  await editor.getByRole("button", { name: "Apply now" }).click();
  await expect(editor).toContainText("Change applied");
  await side.getByTestId("structure-back").click();
  await expect(side.getByTestId("structure-editor")).toHaveCount(0);
  await expect(side.getByTestId("columns-table")).toContainText("last_seen_at");
  // The grid reads the same detail, so it shows the new column too.
  await expect(page.getByRole("columnheader", { name: /^last_seen_at/ })).toBeVisible();
  await expect(side.getByTestId("add-column")).toBeFocused();
});

test("opens the full Schema page from the panel", async ({ page, signedIn }) => {
  void signedIn;
  await openStructure(page);
  await panel(page).getByTestId("structure-open-in-schema").click();
  await page.waitForURL(`**/w/${WS}/c/${CONN}/schema/public/tables/users`);
  await expect(page.getByTestId("table-header")).toBeVisible();
  // The page's tabs wrap at phone width without spilling over the content below.
  await page.setViewportSize({ width: 390, height: 844 });
  const tabs = page.getByRole("tablist");
  const list = await tabs.boundingBox();
  const last = await page.getByRole("tab", { name: "Definition" }).boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(list!.y + list!.height);
  if (SHOTS) {
    await page.screenshot({
      path: `${SHOTS}/27-schema-tabs-phone.png`,
      fullPage: true,
      animations: "disabled",
    });
  }
  await expect(page.getByRole("complementary", { name: /^Structure of / })).toHaveCount(0);
});

test("fits a phone as a bottom sheet, and reads in the dark", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(gridPath("orders"));
  await page.getByTestId("structure-open").click();
  const sheet = page.getByRole("dialog", { name: /^Structure of / });
  await expect(sheet.getByTestId("columns-table")).toBeVisible();
  await expectNoSidewaysScroll(page);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/25-structure-phone.png`, animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByTestId("structure-open").click();
  await panel(page).getByRole("tab", { name: "Constraints" }).click();
  await expect(panel(page).getByRole("tab", { name: "Constraints" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  if (SHOTS)
    await page.screenshot({
      path: `${SHOTS}/26-structure-dark.png`,
      fullPage: true,
      animations: "disabled",
    });
});
