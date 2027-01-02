import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;

test.beforeEach(async ({ request }) => resetMock(request));

test("launches import from tables list, parses CSV in worker, inits, and uploads chunk", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/tables`);
  await page.getByTestId("tables-import-btn").click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}/c/${CONN}/tables/import`));

  const fileInput = page.getByTestId("import-file-input");
  await fileInput.setInputFiles({
    name: "e2e_users.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("id,email\n1,ada@example.com\n2,linus@example.com\n"),
  });

  await expect(page.getByTestId("import-parsed-summary")).toContainText("2 rows, 2 columns");
  await page.getByTestId("import-init-btn").click();
  await expect(page.getByTestId("import-schema-ready-alert")).toBeVisible();

  await page.getByTestId("import-upload-btn").click();
  await expect(page.getByTestId("import-complete-card")).toBeVisible();
  await expect(page.getByTestId("import-open-table-link")).toBeVisible();

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 900, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  }
});
