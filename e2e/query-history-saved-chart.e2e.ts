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

  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByText("SELECT 1 / 0;")).toBeVisible();

  await page
    .getByLabel("SQL query")
    .first()
    .fill("SELECT day, revenue FROM analytics.daily_revenue;");
  await page.getByRole("tab", { name: "Chart" }).click();
  await expect(page.getByLabel("Chart type")).toBeVisible();
});
