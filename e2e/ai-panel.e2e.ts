import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";
import { slidePanel } from "./migrations-shared.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const QUERY_PATH = `/w/${WS}/c/${CONN}/query`;

test.beforeEach(async ({ request }) => resetMock(request));

test("opens AI panel via SlidePanelHost, streams NL->SQL, shows quota and tabs, and exposes AI tab on /migrations/new", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(QUERY_PATH);
  await page.getByRole("button", { name: "AI", exact: true }).click();
  const panel = slidePanel(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/88 of 100 left today/)).toBeVisible();
  await panel.getByLabel("Describe the SQL you need").fill("list users");
  await panel.getByRole("button", { name: "Generate SQL" }).click();
  await expect(panel.getByText("SELECT id FROM public.users;")).toBeVisible();
  await expectAxeClean(page);

  await page.goto(`/w/${WS}/c/${CONN}/migrations/new`);
  await expect(page.getByRole("tab", { name: "AI" })).toBeVisible();
  await page.getByRole("tab", { name: "AI" }).click();
  await expect(page.getByTestId("new-migration-ai-tab")).toBeVisible();
});
