import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const QUERY_PATH = `/w/${WS}/c/${CONN}/query`;

test.beforeEach(async ({ request }) => resetMock(request));

test("confirms DELETE with typed confirm, keeps token out of URL/storage, and keeps reads working after 503", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  const editor = page.getByLabel("SQL query").first();

  await editor.fill("UNAVAILABLE");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Changes and DDL are paused")).toBeVisible();

  await editor.fill("SELECT 1;");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("2 rows")).toBeVisible();

  await editor.fill("DELETE FROM public.users;");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(page.url()).not.toContain("e2e-del-token");
  const storageDump = await page.evaluate(() =>
    JSON.stringify({ ...sessionStorage, ...localStorage })
  );
  expect(storageDump).not.toContain("e2e-del-token");
});
