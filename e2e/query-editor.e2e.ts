import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const QUERY_PATH = `/w/${WS}/c/${CONN}/query`;
const sqlEditor = (page: import("@playwright/test").Page) =>
  page.locator('[data-slot="sql-editor"] [contenteditable="true"]');

test.beforeEach(async ({ request }) => resetMock(request));

test("runs SQL, shows server row_count, persists drafts in sessionStorage, and passes axe", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  const editor = sqlEditor(page);
  await expect(editor).toBeVisible();
  await editor.fill("SELECT id, email FROM public.users;");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("2 rows")).toBeVisible();
  await expect(page.getByText("9007199254740993")).toBeVisible();
  await expectAxeClean(page);
  await page.reload();
  await expect(page.getByText("SELECT id, email FROM public.users;")).toBeVisible();
});

test("renders rolled-back batch warning and DDL migration outcome link", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  const editor = sqlEditor(page);
  await editor.fill("BATCH_ROLLBACK");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText(/Nothing from this batch was kept/)).toBeVisible();

  await editor.fill("ALTER TABLE public.users ADD COLUMN nickname text;");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(
    page
      .getByTestId("schema-change-outcome")
      .or(page.locator('[data-slot="schema-change-outcome"]'))
  ).toBeVisible();
});

test("shows INVALID_ROLLBACK_SQL refusal, RLS hint, and timeout-strike warning", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  const editor = sqlEditor(page);

  await page.getByText("Schema change options").click();
  await page.getByLabel("Rollback SQL (optional)").fill("DROP INVALID;");
  await editor.fill("BAD_DOWN");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("INVALID_ROLLBACK_SQL")).toBeVisible();
  await expect(page.getByText("Rollback SQL failed syntax validation.")).toBeVisible();

  await page.getByLabel("Rollback SQL (optional)").fill("");
  await editor.fill("RLS_FAIL");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("RLS_VIOLATION")).toBeVisible();
  await expect(page.getByText(/Row-level security blocked this statement/)).toBeVisible();

  await editor.fill("TIMEOUT_FAIL");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText(/20 statement timeouts within one hour/)).toBeVisible();
});

test("passes axe across 390, 900, and 1440 viewports and persists phone rail tab in ?rail", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 900, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(QUERY_PATH);
    await expect(sqlEditor(page)).toBeVisible();
    await expectAxeClean(page);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(QUERY_PATH);
  await page.getByRole("button", { name: "Saved", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("tab", { name: "History" }).click();
  await expect(page).toHaveURL(/rail=history/);
  await expect(sheet.getByText("SELECT 1 / 0;")).toBeVisible();
  await expectAxeClean(page);
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(overflows).toBe(false);

  await page.reload();
  await expect(page).toHaveURL(/rail=history/);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("tab", { name: "History" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
});
