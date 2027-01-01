import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { BACKUP_ID } from "#lib/testing/api/fixtures/backups.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const BACKUPS_PATH = `/w/${WS}/c/${CONN}/backups`;

test.beforeEach(async ({ request }) => resetMock(request));

test("lists backups, creates a backup, inspects health & diff tabs, and passes axe across viewports", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(BACKUPS_PATH);

  await expect(page.getByTestId(`backup-row-${BACKUP_ID}`)).toBeVisible();
  await expect(page.getByTestId("backups-external-storage-banner")).toBeVisible();
  await expect(page.getByTestId("open-restore-sessions-banner")).toBeVisible();

  await page.getByTestId("open-create-backup-btn").click();
  await page.getByTestId("create-backup-label").fill("e2e-manual-snap");
  await page.getByTestId("create-backup-submit").click();
  await expect(page.getByRole("button", { name: "e2e-manual-snap" })).toBeVisible();

  await page.getByTestId(`backup-open-${BACKUP_ID}`).click();
  await expect(page.getByTestId("backup-detail-panel")).toBeVisible();
  await page.getByTestId("drawer-health-tab").click();
  await expect(page.getByTestId("backup-health-checks")).toBeVisible();

  await page.getByTestId("backups-tab-schedule").click();
  await expect(page.getByTestId("backup-schedule-tab")).toBeVisible();

  await page.getByTestId("backups-tab-diff").click();
  await expect(page.getByTestId("backup-diff-tab")).toBeVisible();

  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 10_000 });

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
