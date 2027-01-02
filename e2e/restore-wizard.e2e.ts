import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { BACKUP_ID } from "#lib/testing/api/fixtures/backups.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const RESTORE_PATH = `/w/${WS}/c/${CONN}/backups/${BACKUP_ID}/restore`;

test.beforeEach(async ({ request }) => resetMock(request));

test("completes full restore session lifecycle from proposal through preflight, snapshot ack, and start", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(RESTORE_PATH);
  await expect(page.getByTestId("restore-wizard")).toBeVisible();

  await page.getByTestId("proposal-sql-tab").click();
  await expect(page.getByText(/reconcile public\.orders/)).toBeVisible();
  await page.getByRole("tab", { name: "Schema reconciliation" }).click();

  await page.getByTestId("create-restore-session-btn").click();
  await expect(page).toHaveURL(/\?session=/);

  await page.getByTestId("run-preflight-btn").click();
  await expect(page.getByTestId("preflight-result")).toBeVisible();

  await page.getByTestId("stage-download-snapshot-btn").click();
  await expect(page.getByTestId("snapshot-verification-info")).toBeVisible();
  await page.getByTestId("ack-snapshot-btn").click();

  await page.getByTestId("start-restore-btn").click();
  await expect(page.getByTestId("restore-complete-alert")).toBeVisible();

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
