import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 4 task 60: the connection's Tables list.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const list = (schema?: string) =>
  `/w/${WS}/c/${CONN}/tables${schema ? `?schema=${encodeURIComponent(schema)}` : ""}`;

test.beforeEach(async ({ request }) => resetMock(request));

test("chooses public by default and lists its tables, views and foreign tables", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(list());
  const tables = page.getByRole("grid", { name: "Tables in public" });
  await expect(tables).toBeVisible();
  await expect(page.getByRole("link", { name: "users", exact: true })).toBeVisible();
  await expect(page.getByText("View", { exact: true })).toBeVisible();
  await expect(page.getByText("Foreign", { exact: true })).toBeVisible();
  await expectAxeClean(page);
});

test("lists another schema's tables from the address", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(list("sales"));
  await expect(page.getByRole("grid", { name: "Tables in sales" })).toBeVisible();
  await expect(page.getByRole("link", { name: "invoices" })).toBeVisible();
  await expect(page.getByRole("link", { name: "users", exact: true })).toHaveCount(0);
});

test("shows a name the table routes refuse without a link, and says why", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(list());
  const refused = page.getByTestId("table-refused");
  await expect(refused).toContainText("Order-Items");
  await expect(page.getByRole("link", { name: "Order-Items" })).toHaveCount(0);
});

test("opens a table's rows from its link", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(list());
  await page.getByRole("link", { name: "users", exact: true }).click();
  await page.waitForURL(`**/w/${WS}/c/${CONN}/tables/public/users`);
  await expect(page.getByRole("grid", { name: "Rows of public.users" })).toBeVisible();
  await expect(page.getByRole("gridcell", { name: "ada@example.com", exact: true })).toBeVisible();
});
