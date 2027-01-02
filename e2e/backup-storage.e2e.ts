import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean, expectNoSidewaysScroll } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

const WS = workspaces.owner.id;
const STORAGE_PATH = `/w/${WS}/settings/backup-storage`;

test.beforeEach(async ({ request }) => resetMock(request));

test("manages BYO-S3 configuration, external cap, and disables back to managed pool", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(STORAGE_PATH);

  await expect(page.getByTestId("storage-settings-view")).toBeVisible();
  await expect(page.getByTestId("storage-connected-banner")).toContainText("calyphant-backups");

  await page.getByTestId("storage-cap-input").fill("25");
  await page.getByRole("button", { name: "Update external cap" }).click();

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 900, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await expectNoSidewaysScroll(page);
    await expectAxeClean(page);
  }

  await page.getByTestId("storage-disable-btn").click();
  await page.getByRole("button", { name: "Switch back to managed storage" }).last().click();
  await expect(page.getByTestId("storage-connected-banner")).toHaveCount(0);
});
