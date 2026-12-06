import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 5 tasks 27 to 31 and 36: one table's structure, its tabs and the kind rules.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const tablePage = (table: string, tab?: string) =>
  `/w/${WS}/c/${CONN}/schema/public/tables/${table}${tab ? `?tab=${tab}` : ""}`;
const SHOTS = process.env.SCHEMA_SHOTS;

test.beforeEach(async ({ request }) => resetMock(request));

test("opens a table from the Schema list and shows its columns", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public`);
  await page.getByRole("link", { name: "users", exact: true }).click();
  await page.waitForURL(`**${tablePage("users")}`);
  await expect(page.getByTestId("table-header")).toContainText("users");
  await expect(page.getByTestId("table-comment")).toHaveText("People who can sign in.");
  const columns = page.getByTestId("columns-table");
  await expect(columns).toContainText("email_upper");
  await expect(columns).toContainText("Generated: upper(email)");
  await expect(page.getByTestId("browse-data")).toBeVisible();
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-table-columns.png`, fullPage: true });
});

test("keeps the tab in the address", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(tablePage("users"));
  await page.getByTestId("tab-indexes").click();
  await page.waitForURL(`**${tablePage("users", "indexes")}`);
  await expect(page.getByTestId("indexes-table")).toContainText("Only rows where");
  await page.reload();
  await expect(page.getByTestId("indexes-table")).toBeVisible();
});

test("reads the constraints when their tab opens", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(tablePage("users", "constraints"));
  const list = page.getByTestId("constraints-list");
  await expect(list).toContainText("users_pkey");
  await expect(list).toContainText("age_not_negative");
});

test("lists outgoing and incoming keys, each linking to its table", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(tablePage("users", "relationships"));
  const incoming = page.getByTestId("incoming-keys");
  await expect(incoming).toContainText("orders_user_fk");
  await incoming.getByRole("link", { name: "orders" }).click();
  await page.waitForURL(`**${tablePage("orders")}`);
  await page.getByTestId("tab-relationships").click();
  await expect(page.getByTestId("outgoing-keys")).toContainText("CASCADE");
});

test("shows security from the one detail read", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(tablePage("users", "security"));
  await expect(page.getByTestId("rls-state")).toContainText("On");
  await expect(page.getByTestId("policies-list")).toContainText("own_rows");
  await expect(page.getByTestId("policies-list")).toContainText("Written in SQL");
  await expect(page.getByTestId("grants-table")).toContainText("MAINTAIN");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/6-table-security.png`, fullPage: true });
});

test("says Unknown where the role could not read security or triggers", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(tablePage("legacy", "security"));
  await expect(page.getByTestId("rls-unknown")).toBeVisible();
  await expect(page.getByTestId("grants-unknown")).toBeVisible();
  await page.getByTestId("tab-triggers").click();
  await expect(page.getByTestId("triggers-unknown")).toBeVisible();
});

test("shows triggers with their state and WHEN condition", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(tablePage("audit_log", "triggers"));
  const list = page.getByTestId("triggers-list");
  await expect(list).toContainText("audit_log_touch");
  await expect(list).toContainText("Disabled");
  await expect(list).toContainText("Update of action");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-table-triggers.png`, fullPage: true });
});

test("shows a view's three tabs and its definition", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(tablePage("daily_totals"));
  await expect(page.getByTestId("tab-indexes")).toHaveCount(0);
  await expect(page.getByTestId("browse-data")).toHaveCount(0);
  await page.getByTestId("tab-definition").click();
  await expect(page.getByTestId("definition")).toContainText("CREATE MATERIALIZED VIEW");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/8-view-definition.png`, fullPage: true });
});

test("names the extension that owns a table", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(tablePage("spatial_ref_sys"));
  await expect(page.getByTestId("extension-owned")).toContainText("postgis");
});

test("sends a table that is gone back to the list with a notice", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(tablePage("nowhere"));
  await page.waitForURL(`**/w/${WS}/c/${CONN}/schema/public`);
  await expect(page.getByRole("grid", { name: "Tables and views in public" })).toBeVisible();
});

// Task 37 (D24): the Definition tab's live against projected.
test("shows a table live against projected, marking what a pending migration changes", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(tablePage("users", "definition"));
  const section = page.getByTestId("projected-columns");
  await expect(section.getByTestId("projected-after")).toContainText("last_seen_at");
  await expect(section.getByTestId("projected-live")).not.toContainText("last_seen_at");
  const marked = section.getByTestId("projected-changed");
  await expect(marked).toHaveCount(1);
  await expect(marked).toHaveAttribute("title", "Add last_seen_at to users");
  await expectAxeClean(page);
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/32-definition-projected.png`, fullPage: true });
  }

  await page.goto(tablePage("orders", "definition"));
  await expect(page.getByTestId("projected-nothing")).toBeVisible();
});

// Task 38 (D24): the whole schema as SQL, through the streaming route.
test("exports a schema as SQL, and comes back with a notice when the export is refused", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public`);
  const downloading = page.waitForEvent("download");
  await page.getByTestId("export-schema-sql").click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("schema_app_public.sql");
  const path = await download.path();
  const { readFile } = await import("node:fs/promises");
  const sql = await readFile(path, "utf8");
  expect(sql).toContain("-- Schema public");
  expect(sql).toContain("CREATE TABLE public.users ();");
  // The page stayed where it was.
  await expect(page).toHaveURL(new RegExp(`/schema/public$`));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/33-schema-export.png` });

  await page.goto(`/w/${WS}/c/${CONN}/schema/sales`);
  await page.getByTestId("export-schema-sql").click();
  await expect(page.getByText("The schema could not be exported.")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/schema/sales$`));

  // A name the export refuses offers no export at all.
  await page.goto(`/w/${WS}/c/${CONN}/schema/${encodeURIComponent("Weird-Schema")}`);
  await expect(page.getByText("Weird-Schema has no tables or views")).toBeVisible();
  await expect(page.getByTestId("export-schema-sql")).toHaveCount(0);
});
