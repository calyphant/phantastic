import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const QUERY_PATH = `/w/${WS}/c/${CONN}/query`;

test.beforeEach(async ({ request }) => resetMock(request));

test("runs SQL, shows server row_count, persists drafts in sessionStorage, and passes axe", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  const editor = page.getByLabel("SQL query").first();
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
  const editor = page.getByLabel("SQL query").first();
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
