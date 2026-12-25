import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const QUERY_PATH = `/w/${WS}/c/${CONN}/query`;

test.beforeEach(async ({ request }) => resetMock(request));

test("gates saved Delete on is_owner, filters by tag, pages history, and lazily describes chart columns", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  await expect(page.getByRole("button", { name: /Delete Active users/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Delete Daily revenue/ })).toHaveCount(0);

  await page.getByLabel("Filter by tag").fill("billing");
  await expect(page.getByText("Daily revenue")).toBeVisible();
  await expect(page.getByText("Active users")).toHaveCount(0);
  await page.getByLabel("Filter by tag").fill("");

  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByText("SELECT 1 / 0;")).toBeVisible();

  const editor = page.locator('[data-slot="sql-editor"] [contenteditable="true"]');
  await editor.fill("SELECT day, revenue FROM analytics.daily_revenue;");
  await page.getByRole("tab", { name: "Chart" }).click();
  await expect(page.getByLabel("Chart type")).toBeVisible();

  await editor.fill("DESCRIBE_ERROR");
  await expect(page.getByRole("alert").filter({ hasText: "Cannot describe query" })).toBeVisible();
});
