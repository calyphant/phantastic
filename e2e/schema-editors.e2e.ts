import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 5 tasks 40 to 44 and 86: the column editors through the schema-change flow.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const users = `/w/${WS}/c/${CONN}/schema/public/tables/users`;
const SHOTS = process.env.SCHEMA_SHOTS;

test.beforeEach(async ({ request }) => resetMock(request));

test("adds a column: preview, apply, and the table shows it", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(users);
  await page.getByTestId("add-column").click();
  const panel = page.getByRole("complementary");
  await panel.getByLabel("Column name").fill("last_seen_at");
  await panel.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "timestamptz", exact: true }).click();
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("ADD COLUMN last_seen_at timestamptz");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/9-add-column-preview.png`, fullPage: true });
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(panel).toContainText("Change applied");
  await expect(page.getByTestId("columns-table")).toContainText("last_seen_at");
});

test("drops a column only after the typed confirmation", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(users);
  await page.getByTestId("column-actions-age").click();
  await page.getByRole("menuitem", { name: "Drop" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: "Preview change" }).click();
  await expect(panel).toContainText("DROP COLUMN age");
  await panel.getByRole("button", { name: "Apply now" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox", { name: /^Type public\.users\.age/ }).fill("public.users.age");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/10-drop-confirm.png`, fullPage: true });
  await dialog.getByRole("button", { name: "Confirm change" }).click();
  await expect(panel).toContainText("Change applied");
  await expect(page.getByTestId("columns-table").getByText("age", { exact: true })).toHaveCount(0);
});

test("renames a column, sending only the changed field", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(users);
  await page.getByTestId("column-actions-score").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByTestId("nothing-changed")).toBeVisible();
  await panel.getByLabel("New name").fill("rating");
  await panel.getByRole("button", { name: "Preview change" }).click();
  // The mock writes one statement per field the body carries, so the preview shows what was sent.
  await expect(panel).toContainText("RENAME COLUMN score TO rating");
  await expect(panel).not.toContainText("ALTER COLUMN score TYPE");
  await expect(panel).not.toContainText("NOT NULL");
  await panel.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByTestId("columns-table")).toContainText("rating");
});

test("offers no column editors on an extension's table, but keeps the comment", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/tables/spatial_ref_sys`);
  await expect(page.getByTestId("add-column")).toHaveCount(0);
  await page.getByTestId("column-actions-srid").click();
  await expect(page.getByRole("menuitem", { name: "Comment" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Drop" })).toHaveCount(0);
});
