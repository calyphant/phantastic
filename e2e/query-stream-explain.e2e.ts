import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const QUERY_PATH = `/w/${WS}/c/${CONN}/query`;

test.beforeEach(async ({ request }) => resetMock(request));

test("streams rows with Run all rows, handles STREAM_READ_ONLY, and renders Explain plan tree", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  const editor = page.getByLabel("SQL query").first();

  await editor.fill("SELECT id, email FROM public.users;");
  await page.getByRole("button", { name: "Run all rows" }).click();
  await expect(page.getByText("2 rows")).toBeVisible();

  await editor.fill("DELETE FROM public.users;");
  await page.getByRole("button", { name: "Run all rows" }).click();
  await expect(page.getByText("STREAM_READ_ONLY")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run instead" })).toBeVisible();

  await editor.fill("SELECT id FROM public.users;");
  await page.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(page.getByRole("tree")).toBeVisible();
});
