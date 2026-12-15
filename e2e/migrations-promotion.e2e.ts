import { SERIES } from "#lib/testing/api/fixtures/migrations.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";
import { page_, SHOTS, socketOpen, WS, type E2EPage } from "./migrations-shared.ts";

// Phase 6 task 86: Promotion — environments; a promotion through drift, import and apply,
// and a stale drift.

test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });
test.beforeEach(async ({ request }) => resetMock(request));

// Phase 6 task 64, D28: the environments page creates, renames and deletes, in the order
// returned, and a viewer reads it with no controls.
const environmentsPage = `/w/${WS}/settings/environments`;

test("manages environments: create, rename and delete", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(environmentsPage);
  await expect(page.getByTestId("environments-page")).toBeVisible();
  const list = page.getByTestId("environments-list");
  await expect(list).toContainText("Staging");
  await expect(list).toContainText("Production");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/42-environments.png`, fullPage: true });

  await page.getByTestId("environments-add").click();
  await page.getByTestId("environment-name").fill("QA");
  await page.getByTestId("environment-order").fill("3");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/43-environments-create.png` });
  await page.getByTestId("environment-save").click();
  await expect(page.getByTestId("environments-notice")).toHaveText("Environment added.");
  await expect(list).toContainText("QA");

  const row = list.locator("li", { hasText: "QA" });
  await row.getByRole("button", { name: "Edit environment" }).click();
  await page.getByTestId("environment-name").fill("QA 2");
  await page.getByTestId("environment-save").click();
  await expect(page.getByTestId("environments-notice")).toHaveText("Environment saved.");
  await expect(list).toContainText("QA 2");

  await row.getByRole("button", { name: "Delete environment" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Promotion runs keep the id for audit only."
  );
  await page.getByTestId("environment-delete-confirm").click();
  await expect(page.getByTestId("environments-notice")).toHaveText("Environment deleted.");
  await expect(list).not.toContainText("QA 2");
});

test("the environments page at 390 px", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(environmentsPage);
  await expect(page.getByTestId("environments-page")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/44-environments-mobile.png` });
});

test("a viewer reads the environments page and sees no controls", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${workspaces.viewer.id}/settings/environments`);
  await expect(page.getByTestId("environments-page")).toBeVisible();
  await expect(page.getByTestId("environments-list")).toContainText("Staging");
  await expect(page.getByTestId("environments-add")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit environment" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete environment" })).toHaveCount(0);
  await expectAxeClean(page);
});

// Phase 6 tasks 66 to 69, D27: the promotion wizard, from the branch panel to the applied
// outcome, with the drift report, the run's environment, and one confirmation for the run.
async function openPromoteDialog(page: E2EPage) {
  await page.goto(`${page_}/branches`);
  await expect(page.getByTestId("branches-page")).toBeVisible();
  await page.getByTestId("branches-view-list").click();
  await page.getByTestId(`branch-list-row-${SERIES.billing.id}`).click();
  await expect(page.getByTestId("branch-panel")).toBeVisible();
  await page.getByTestId("branch-panel-promote").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Promote billing-v2");
  await page.getByTestId("promote-target").click();
  await page.getByRole("option", { name: "Production · Replica", exact: true }).click();
  await expect(page.getByTestId("promote-target")).toContainText("Production · Replica");
}

async function createPromotion(page: E2EPage) {
  await openPromoteDialog(page);
  await page.getByTestId("promote-create").click();
  await page.waitForURL(/\/migrations\/promote\//);
  await expect(page.getByTestId("promotion-run")).toBeVisible();
}

async function toApplyStep(page: E2EPage) {
  await createPromotion(page);
  await expect(page.getByTestId("promotion-step-drift")).toContainText("Current step");
  await page.getByTestId("promotion-drift-run").click();
  // A ready drift check moves the wizard on; the report is only shown on a blocked run.
  await expect(page.getByTestId("promotion-step-import")).toContainText("Current step");
  await page.getByTestId("promotion-import-run").click();
  await expect(page.getByTestId("promotion-step-apply")).toContainText("Current step");
}

test("promotes a branch through the wizard: drift, import, apply, applied", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await openPromoteDialog(page);
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/45-promote-dialog.png` });
  await page.getByTestId("promote-create").click();
  await page.waitForURL(/\/migrations\/promote\//);
  await expect(page.getByTestId("promotion-run")).toBeVisible();
  await socketOpen(request);
  await expect(page.getByTestId("promotion-step-drift")).toContainText("Current step");
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/46-promotion-drift-step.png`, fullPage: true });
  // A ready drift check moves the wizard on: the report itself is only shown while the drift
  // step is current, which is the blocked run below.
  await page.getByTestId("promotion-drift-run").click();
  await expect(page.getByTestId("promotion-step-import")).toContainText("Current step");
  await expect(page.getByTestId("promotion-import")).toContainText("Production");
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/48-promotion-import-step.png`, fullPage: true });
  await page.getByTestId("promotion-import-run").click();
  await expect(page.getByTestId("promotion-step-apply")).toContainText("Current step");
  await expect(page.getByTestId("promotion-apply")).toContainText("Migration 1");
  await expectAxeClean(page);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/49-promotion-apply-step.png`, fullPage: true });
  await page.getByTestId("promotion-apply-run").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByTestId("promotion-run")).toContainText("Promotion applied.", {
    timeout: 30_000,
  });
  await expect(page.getByTestId("promotion-step-outcome")).toContainText("Current step");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/50-promotion-applied.png`, fullPage: true });
});

test("a hard-block drift report stops the wizard on the drift check", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await createPromotion(page);
  const drift = await request.post("http://localhost:4174/__mock/promotion/drift", {
    data: { outcome: "blocked" },
  });
  expect(drift.status()).toBe(204);
  await page.getByTestId("promotion-drift-run").click();
  const report = page.getByTestId("promotion-drift-report");
  await expect(report).toBeVisible();
  await expect(report).toContainText("Blocked by drift");
  await expect(report).toContainText("Hard block");
  await expect(report).toContainText("Target schema epoch");
  await expect(page.getByTestId("promotion-drift-blocked")).toBeVisible();
  await expect(page.getByTestId("promotion-bundle")).toContainText("sha256:00000000");
  await expect(page.getByTestId("promotion-step-drift")).toContainText("Current step");
  await expectAxeClean(page);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/47-promotion-drift-blocked.png`, fullPage: true });
});

test("a stale drift returns the wizard to the drift check", async ({ page, request, signedIn }) => {
  void signedIn;
  await toApplyStep(page);
  const stale = await request.post("http://localhost:4174/__mock/promotion/stale", {
    data: { stale: true },
  });
  expect(stale.status()).toBe(204);
  await page.getByTestId("promotion-apply-run").click();
  // The refusal re-reads the run, and the re-read run is blocked: the wizard moves to the
  // drift step on its own, with the re-check offer — no button to press to get there.
  await expect(page.getByTestId("promotion-step-drift")).toContainText("Current step");
  await expect(page.getByTestId("promotion-run")).toContainText("Blocked");
  await expect(page.getByTestId("promotion-drift-run")).toBeVisible();
  await expect(page.getByTestId("promotion-apply-run")).toHaveCount(0);
  await expectAxeClean(page);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/62-promotion-blocked-run.png`, fullPage: true });
  // A fresh drift check moves the wizard back to Apply with the new epoch and checksum.
  await page.getByTestId("promotion-drift-run").click();
  await expect(page.getByTestId("promotion-step-apply")).toContainText("Current step");
  await expect(page.getByTestId("promotion-apply-run")).toBeVisible();
  await expectAxeClean(page);
});

// A stale drift with the run still ready and a warning report: no re-check — a force approval.
test("a stale drift with warnings offers a force approval", async ({ page, request, signedIn }) => {
  void signedIn;
  await toApplyStep(page);
  const stale = await request.post("http://localhost:4174/__mock/promotion/stale", {
    data: { stale: true, outcome: "warning" },
  });
  expect(stale.status()).toBe(204);
  await page.getByTestId("promotion-apply-run").click();
  await expect(page.getByTestId("promotion-apply-drift-warning")).toBeVisible();
  await expect(page.getByTestId("promotion-apply-back-to-drift")).toHaveCount(0);
  await expect(page.getByTestId("promotion-step-apply")).toContainText("Current step");
  await expectAxeClean(page);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/63-promotion-warning-force.png`, fullPage: true });
  await page.getByTestId("promotion-apply-force").click();
  const dialog = page.getByRole("alertdialog");
  await page.getByTestId("force-reason").fill("Hotfix for INC-42");
  await dialog.getByRole("button", { name: "Force apply" }).click();
  // The force resend meets the environment's confirmation, then applies.
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByTestId("promotion-run")).toContainText("Promotion applied.", {
    timeout: 30_000,
  });
  await expect(page.getByTestId("promotion-step-outcome")).toContainText("Current step");
  await expectAxeClean(page);
});

test("the promotion run page at 390 px", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await createPromotion(page);
  await expect(page.getByTestId("promotion-run")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/51-promotion-run-mobile.png` });
});
