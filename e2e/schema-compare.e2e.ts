import { gzipSync } from "node:zlib";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 5 task 87 (D28, D29): Compare through its job for each source, and saving the SQL as a
// migration.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const SHOTS = process.env.SCHEMA_SHOTS;

test.beforeEach(async ({ request }) => resetMock(request));

test("compares with another connection and with pasted SQL, and saves the SQL", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public`);
  await page.getByRole("link", { name: "Compare" }).click();
  await expect(page).toHaveURL(/\/schema\/public\/compare$/);
  await page.getByTestId("compare-target").click();
  await page.getByRole("option", { name: "Replica" }).click();
  await page.getByTestId("compare-run").click();
  await expect(page.getByTestId("diff-result")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("diff-direction")).toHaveText("Production compared with Replica");
  await expect(page.getByTestId("diff-group-column")).toContainText("users.legacy_flag");
  await expect(page.getByText("Destructive: 1")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/17-compare.png`, fullPage: true });

  await page.getByTestId("save-diff").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("This SQL changes this connection to match Replica.");
  await dialog.getByLabel("Label").fill("Match replica");
  await dialog.getByRole("button", { name: "Save as migration" }).click();
  await expect(dialog.getByTestId("diff-saved")).toContainText("20261205120000");
  await dialog.getByRole("button", { name: "Done" }).click();

  await page.getByTestId("compare-tab-sql").click();
  await page.getByRole("textbox", { name: "Target schema SQL" }).click();
  await page.keyboard.type("CREATE TABLE invoices_archive (id bigint);");
  await page.getByTestId("compare-run").click();
  await expect(page.getByTestId("diff-direction")).toHaveText(
    "Production compared with Pasted SQL",
    { timeout: 10_000 }
  );
  await expect(page.getByTestId("diff-group-table")).toContainText("invoices_archive");
});

test("compares with a backup file, refusing one that is not .gz before upload", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${CONN}/schema/public/compare?source=backup`);
  const file = page.getByLabel("Backup file (.gz)");
  await file.setInputFiles({
    name: "schema.sql",
    mimeType: "text/plain",
    buffer: Buffer.from("CREATE TABLE x (id int);"),
  });
  await expect(page.getByTestId("compare-file-problem")).toContainText(".gz");
  await file.setInputFiles({
    name: "nightly.calyph.gz",
    mimeType: "application/gzip",
    buffer: gzipSync("-- a backup"),
  });
  await expect(page.getByTestId("compare-file-problem")).toHaveCount(0);
  await page.getByTestId("compare-run").click();
  await expect(page.getByTestId("diff-direction")).toHaveText(
    "Production compared with nightly.calyph.gz",
    { timeout: 10_000 }
  );
  await expect(page.getByTestId("diff-group-enum")).toContainText("order_status");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/26-compare-backup.png`, fullPage: true });
});
