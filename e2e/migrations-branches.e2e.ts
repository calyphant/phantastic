import { SERIES, seriesById } from "#lib/testing/api/fixtures/migrations.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";
import { page_, SHOTS } from "./migrations-shared.ts";

// Phase 6 task 86: Branches — create, activate, compare, merge.

test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });
test.beforeEach(async ({ request }) => resetMock(request));

// Design fix (C29): the branches canvas shows each series' status as a badge.
test("shows the branches canvas with series status badges", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/branches`);
  await expect(page.getByTestId("branches-page")).toBeVisible();
  const canvas = page.getByRole("group", { name: "Branch canvas" });
  await expect(canvas).toHaveAttribute("aria-busy", "false", { timeout: 60_000 });
  // The active series node shows its status as a badge, never a capitalised wire value.
  await expect(canvas.getByText("Active").first()).toBeVisible();
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/37-branches-canvas.png`, fullPage: true });
});

// Phase 6 task 60: the new-branch dialog, from the branches page.
test("creates a branch through the new-branch dialog", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/branches`);
  await expect(page.getByTestId("branches-page")).toBeVisible();
  await page.getByRole("button", { name: "New branch" }).click();
  await expect(page.getByTestId("branches-new")).toBeVisible();
  await page.getByTestId("new-branch-name").fill("release-2");
  await page.getByTestId("new-branch-description").fill("The release branch.");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/38-new-branch-dialog.png` });
  await page.getByTestId("new-branch-create").click();
  // The dialog closes; its name field is gone (branches-new is the trigger button, which stays).
  await expect(page.getByTestId("new-branch-name")).toHaveCount(0);
});

// Activating a branch (D26): the panel's Make active opens the confirm dialog, and the
// confirmed activation names the new active branch with its pending count.
test("activates a branch from its panel", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/branches`);
  await expect(page.getByTestId("branches-page")).toBeVisible();
  await page.getByTestId("branches-view-list").click();
  await page.getByTestId(`branch-list-row-${SERIES.billing.id}`).click();
  await expect(page.getByTestId("branch-panel")).toBeVisible();
  await page.getByTestId("branch-panel-make-active").click();
  await page.getByTestId("branch-panel-activate-confirm").click();
  await expect(page.getByTestId("branch-panel-activation")).toContainText(
    "billing-v2 is now the active branch."
  );
  await expectAxeClean(page);
  await page.getByTestId("branch-panel-activation-done").click();
});

// Phase 6 task 61, D25: billing into main, hard-blocked until every conflict is resolved.
test("compares two branches and keeps Merge blocked", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/branches/compare?source=${SERIES.billing.id}&target=${SERIES.main.id}`);
  await expect(page.getByTestId("branches-compare")).toBeVisible();
  await expect(page.getByTestId("branches-compare-merge-button")).toBeDisabled();
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/39-branches-compare.png`, fullPage: true });
});

// Merging (D25): with the merge-ready control on, the conflicts read answers mergeable, so
// resolving both conflicts enables Merge and the result names the moved count.
test("merges billing into main once both conflicts have a resolution", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const ready = await request.post("http://localhost:4174/__mock/migrations/merge-ready", {
    data: { ready: true },
  });
  expect(ready.status()).toBe(204);
  await page.goto(`${page_}/branches/compare?source=${SERIES.billing.id}&target=${SERIES.main.id}`);
  await expect(page.getByTestId("branches-compare")).toBeVisible();
  const mergeButton = page.getByTestId("branches-compare-merge-button");
  await expect(mergeButton).toBeDisabled();
  await page.getByTestId("branches-compare-resolution-0").click();
  await page.getByRole("option", { name: "Rebase" }).click();
  await page.getByTestId("branches-compare-resolution-1").click();
  await page.getByRole("option", { name: "Squash" }).click();
  await expect(mergeButton).toBeEnabled();
  await mergeButton.click();
  const billingPending = (seriesById(SERIES.billing.id).migrations ?? []).filter(
    (migration) => migration.execution_status === "pending"
  );
  await expect(page.getByTestId("branches-compare-merge-result")).toContainText(
    `Merged ${billingPending.length} migrations.`
  );
  await expectAxeClean(page);
});

test("the branch compare page at 390 px", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${page_}/branches/compare?source=${SERIES.billing.id}&target=${SERIES.main.id}`);
  await expect(page.getByTestId("branches-compare")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/40-branches-compare-mobile.png` });
});
