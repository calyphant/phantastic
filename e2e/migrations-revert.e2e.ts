import { migrationId } from "#lib/testing/api/fixtures/migrations.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";
import { page_, SHOTS } from "./migrations-shared.ts";

// Phase 6 task 87: Revert — rollback-to and rewind with their gates.

test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });
test.beforeEach(async ({ request }) => resetMock(request));

test("rolls back to a target from the Revert page", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/revert`);
  await expect(page.getByTestId("revert-target")).toContainText("Migration 1 · 20261101000001");
  // Both paths are on under the default policy.
  await expect(page.getByTestId("revert-rollback-to")).toBeVisible();
  await expect(page.getByTestId("revert-rewind")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/54-revert-page.png` });
  await page.getByTestId("revert-load-more").click();
  await page.getByTestId("revert-target").click();
  await page.getByRole("option", { name: "Migration 198 · 20261101000198" }).click();
  await page.getByTestId("revert-rollback-to-simulate").click();
  const simulation = page.getByTestId("revert-simulation");
  await expect(simulation.getByTestId("revert-simulation-hops")).toHaveText("3");
  await expect(simulation).toContainText("public.orders.note_199");
  await expect(simulation).toContainText("Unknown");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/55-rollback-to-simulate.png` });
  await page.getByTestId("revert-rollback-to-reason").fill("Hotfix for INC-42");
  await page.getByTestId("revert-rollback-to-run").click();
  await expect(page.getByTestId("revert-done")).toContainText("Rolled back to 20261101000198");
  // The rows after the target left the picker: the timeline shows the first one rolled back.
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId(`row-${migrationId(199)}`)).toContainText("Rolled back");
  await expectAxeClean(page);
});

test("rewinds to a target through the backup step", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/revert`);
  await page.getByTestId("revert-load-more").click();
  await page.getByTestId("revert-target").click();
  await page.getByRole("option", { name: "Migration 198 · 20261101000198" }).click();
  await page.getByTestId("revert-rewind-plan").click();
  const plan = page.getByTestId("revert-plan");
  await expect(plan.getByTestId("revert-plan-hops")).toHaveText("3");
  await expect(plan.getByTestId("revert-plan-reversibility")).toContainText(
    "Needs a snapshot to undo"
  );
  await expect(plan).toContainText("DROP COLUMN note_200");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/56-rewind-plan.png` });
  await page.getByTestId("revert-rewind-simulate").click();
  await expect(page.getByTestId("revert-simulation")).toBeVisible();
  // No apply goes out without a backup choice while the plan requires a snapshot.
  await expect(page.getByTestId("revert-rewind-run")).toHaveCount(0);
  await page.getByTestId("revert-rewind-reason").fill("Hotfix for INC-42");
  await page.getByTestId("backup-auto").click();
  await expect(page.getByTestId("revert-done")).toContainText("Rewind to 20261101000198 applied");
  // The new rewind migration is in the reloaded timeline.
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId(`row-${migrationId(901)}`)).toContainText(
    "Rewind to 20261101000198"
  );
  await expectAxeClean(page);
});

test("the Revert page at 390 px", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${page_}/revert`);
  await expect(page.getByTestId("revert-target")).toBeVisible();
  await expect(page.getByTestId("revert-rollback-to")).toBeVisible();
  await expect(page.getByTestId("revert-rewind")).toBeVisible();
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/57-revert-mobile.png` });
});
