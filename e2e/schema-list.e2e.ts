import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 5 tasks 18 to 23: the Schema list, its redirect, the pending banner and the projected view.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const base = `/w/${WS}/c/${CONN}/schema`;
const SHOTS = process.env.SCHEMA_SHOTS;

test.beforeEach(async ({ request }) => resetMock(request));

test("opens the default schema from /schema, keeping the view", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${base}?view=projected`);
  await page.waitForURL(`**${base}/public?view=projected`);
  await expect(page.getByTestId("changed-by-pending")).toBeVisible();
});

test("lists the schema's tables, views and partitions, with the pending banner", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${base}/public`);
  await expect(page.getByRole("grid", { name: "Tables and views in public" })).toBeVisible();
  await expect(page.getByTestId("pending-banner")).toContainText("1 migration is pending");
  await expect(page.getByTestId("partitions-hidden")).toContainText("12 partitions hidden");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Schema", exact: true })).toHaveAttribute(
    "aria-current",
    "page"
  );
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-schema-list.png`, fullPage: true });

  await page.getByRole("switch", { name: "Show partitions" }).click();
  await expect(page.getByText("measurements_2026_01", { exact: true })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-partitions-shown.png`, fullPage: true });
});

test("switches to the projected view and back", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${base}/public`);
  await page.getByTestId("view-projected").click();
  await page.waitForURL(`**${base}/public?view=projected`);
  await expect(page.getByTestId("changed-by-pending")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-projected.png`, fullPage: true });
  await page.getByRole("radio", { name: "Live" }).click();
  await page.waitForURL(`**${base}/public`);
  await expect(page.getByTestId("changed-by-pending")).toHaveCount(0);
});

test("chooses another schema, and says when nothing is pending", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${base}/public`);
  await page.getByRole("combobox", { name: "Schema", exact: true }).click();
  await page.getByRole("option", { name: "sales" }).click();
  await page.waitForURL(`**${base}/sales`);
  await expect(page.getByText("invoices", { exact: true })).toBeVisible();
  await expect(page.getByTestId("view-projected")).toBeDisabled();
  await expect(page.getByTestId("pending-banner")).toHaveCount(0);
});

test("opens a schema whose name the table routes refuse", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${base}/${encodeURIComponent("Weird-Schema")}`);
  await expect(page.getByText("Weird-Schema has no tables or views")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-empty-schema.png`, fullPage: true });
});

test("replaces a schema the connection does not list with the chosen one", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${base}/nowhere`);
  await page.waitForURL(`**${base}/public`);
  await expect(page.getByRole("grid", { name: "Tables and views in public" })).toBeVisible();
});

test("draws the diagram on demand and opens a table from it by keyboard", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${base}/public`);
  await page.getByTestId("view-diagram").click();
  await expect(page).toHaveURL(/\?view=diagram$/);
  const diagram = page.getByRole("group", { name: "Diagram of public" });
  await expect(diagram).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  await expect(page.getByTestId("diagram-node-sales.customers")).toContainText("sales.customers");
  await expect(page.getByTestId("diagram-unreadable")).toContainText("Unknown");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/18-diagram.png`, fullPage: true });

  const orders = diagram.getByRole("link", { name: "orders", exact: true });
  await orders.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(`**${base}/public/tables/orders`);
});
