import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";
import { CONN, page_, SHOTS, WS } from "./migrations-shared.ts";

// Phase 6 task 85: Governance — the policy edited with a version clash, a window across
// midnight, drift adopted, and the force log. (The diagnostics tab rides along: it is a
// governance tab and no other split file owns it.)

test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });
test.beforeEach(async ({ request }) => resetMock(request));

// Phase 6 tasks 53 and 54 (D22): the drift banner on the migrations page and the overview, and
// Adopt walking the adopted answer.
const setDrift = async (
  request: import("@playwright/test").APIRequestContext,
  drift: string,
  adopt?: string
) => {
  const response = await request.post("http://localhost:4174/__mock/migrations/drift", {
    data: { connection_id: CONN, drift, ...(adopt ? { adopt } : {}) },
  });
  expect(response.status()).toBe(204);
};

test("shows the governance policy, inherited from the workspace", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/governance`);
  const tabs = page.getByTestId("governance-tabs");
  await expect(tabs.getByRole("link", { name: "Policy" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Apply windows" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Force-apply log" })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Diagnostics" })).toBeVisible();
  await expect(page.getByTestId("policy-field-review_required_risk_levels")).toContainText(
    "Security sensitive"
  );
  await expect(page.getByTestId("policy-inherited-review_required_risk_levels")).toContainText(
    "Inherited"
  );
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/27-governance-policy.png`, fullPage: true });
});

test("edits the policy as owner and the view stops calling it inherited", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${page_}/governance`);
  await page
    .getByTestId("policy-edit-review_required_risk_levels")
    .getByRole("checkbox", { name: "Security sensitive" })
    .click();
  await page.getByTestId("policy-save").click();
  await expect(page.getByTestId("policy-saved")).toContainText("Policy saved.");
  await expect(page.getByTestId("policy-inherited-review_required_risk_levels")).toHaveCount(0);
  await expect(page.getByTestId("policy-field-review_required_risk_levels")).toContainText("None");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/28-governance-saved.png`, fullPage: true });
});

// A version clash (D20): two pages read version 1. The first saves, moving the policy to
// version 2, so the second save answers 409. The draft is kept, the stale alert shows, and
// the save tried again on the fresh version succeeds. The 30-second stale window means no
// focus refetch can steal the clash mid-test.
test("a version clash keeps the draft and saves again on the fresh version", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  const other = await page.context().newPage();
  await page.goto(`${page_}/governance`);
  await other.goto(`${page_}/governance`);
  await other.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await page
    .getByTestId("policy-edit-review_required_risk_levels")
    .getByRole("checkbox", { name: "Security sensitive" })
    .click();
  await page.getByTestId("policy-save").click();
  await expect(page.getByTestId("policy-saved")).toContainText("Policy saved.");
  await other
    .getByTestId("policy-edit-review_required_risk_levels")
    .getByRole("checkbox", { name: "Destructive" })
    .click();
  await other.getByTestId("policy-save").click();
  await expect(other.getByTestId("policy-stale")).toBeVisible();
  // The refetch after the clash lands before the save is tried again.
  await expect(other.getByTestId("policy-field-review_required_risk_levels")).toContainText("None");
  await other.getByTestId("policy-save").click();
  await expect(other.getByTestId("policy-saved")).toContainText("Policy saved.");
  await expect(other.getByTestId("policy-field-review_required_risk_levels")).toContainText(
    "Destructive"
  );
  await expectAxeClean(other);
  await other.close();
});

test("the governance page at 390 px", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${page_}/governance`);
  await expect(page.getByTestId("policy-view")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/29-governance-mobile.png` });
});

// Phase 6 tasks 51 and 52 (D21): the windows grid draws the overnight window on two days, and
// the editor creates a window through the form.
test("shows the apply windows grid with the overnight window on two days", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${page_}/governance?tab=windows`);
  const overnight = "b0000000-0000-4000-8000-000000000001";
  await expect(page.getByTestId(`window-cell-${overnight}-0-1320`)).toBeVisible();
  await expect(page.getByTestId(`window-cell-${overnight}-1-0`)).toBeVisible();
  await expect(page.getByTestId(`window-cell-${overnight}-6-1320`)).toBeVisible();
  await expect(page.getByTestId(`window-cell-${overnight}-0-0`)).toBeVisible();
  await expect(page.getByTestId("window-row-b0000000-0000-4000-8000-000000000003")).toContainText(
    "Workspace-wide"
  );
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/30-windows-grid.png`, fullPage: true });
});

test("creates an apply window through the editor", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/governance?tab=windows`);
  await page.getByTestId("window-new").click();
  await page.getByTestId("window-name").fill("E2E night window");
  await page.getByTestId("window-start").fill("22:00");
  await page.getByTestId("window-end").fill("02:00");
  await page.getByTestId("window-save").click();
  await expect(page.getByTestId("window-saved")).toContainText("Window saved.");
  await expect(page.getByTestId("apply-windows-list").getByText("E2E night window")).toBeVisible();
  await expectAxeClean(page);
});

test("the apply windows grid at 390 px", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${page_}/governance?tab=windows`);
  await expect(page.getByTestId("apply-windows-grid")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/36-windows-mobile.png` });
});

test("shows the drift banner and adopts the drift", async ({ page, request, signedIn }) => {
  void signedIn;
  await setDrift(request, "detected");
  await page.goto(page_);
  await expect(page.getByTestId("drift-banner")).toContainText(
    "Changes were made outside Calyphant."
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/31-drift-banner.png` });
  await page.getByTestId("drift-adopt").click();
  await expect(page.getByRole("dialog")).toContainText("Adopt outside changes");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/32-adopt-dialog.png` });
  await page.getByTestId("drift-adopt-label").fill("Emergency index");
  await page.getByTestId("drift-adopt-submit").click();
  await expect(page.getByTestId("drift-adopt-result")).toContainText(
    "Drift adopted as a migration."
  );
  await expect(page.getByTestId("drift-adopt-open")).toBeVisible();
  await page.getByTestId("drift-adopt-done").click();
  // The adoption cleared the drift, so the banner goes away when the policy is re-read.
  await expect(page.getByTestId("drift-banner")).toHaveCount(0);
  await expectAxeClean(page);
});

test("shows the drift banner on the connection overview", async ({ page, request, signedIn }) => {
  void signedIn;
  await setDrift(request, "detected");
  await page.goto(`/w/${WS}/c/${CONN}`);
  await expect(page.getByTestId("drift-banner")).toContainText(
    "Changes were made outside Calyphant."
  );
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/33-overview-drift.png` });
});

// Phase 6 task 55: the force-apply log with unrecorded snapshots, and the diagnostics.
test("shows the force-apply log with unrecorded snapshots", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/governance?tab=force`);
  await expect(page.getByText("Emergency hotfix for production outage")).toBeVisible();
  await expect(page.getByText("Release train could not wait for the window")).toBeVisible();
  await expect(page.getByText("Not recorded").first()).toBeVisible();
  // Each audit's risk is a labelled badge, never the wire value.
  await expect(page.getByText("Destructive")).toBeVisible();
  await expect(page.getByText("Risky")).toBeVisible();
  await expect(page.getByText("2 pending migrations change public.customers.email.")).toBeVisible();
  await expect(page.getByText("Approved: 1 of 1 approvals")).toBeVisible();
  await expect(page.getByTestId("force-showing")).toContainText("Showing 2 of 2.");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/34-force-log.png`, fullPage: true });
});

test("shows the diagnostics with every check", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/governance?tab=diagnostics`);
  await expect(page.getByTestId("diagnostics-status")).toContainText("Warning");
  await expect(page.getByTestId("diagnostics-total")).toContainText("2 findings");
  await expect(page.getByTestId("diagnostics-check-orphaned_series_ids")).toContainText(
    "migration_series_missing"
  );
  await expect(
    page.getByTestId("diagnostics-check-expired_approvals_not_marked_expired")
  ).toContainText("d0000000-0000-4000-8000-000000000002");
  // The expiry is a formatted date with a human label, never the raw ISO string.
  await expect(
    page.getByTestId("diagnostics-check-expired_approvals_not_marked_expired")
  ).toContainText("Dec 1, 2026");
  await expect(
    page.getByTestId("diagnostics-check-expired_approvals_not_marked_expired")
  ).not.toContainText("2026-12-01T00:00:00.000Z");
  await expect(page.getByTestId("diagnostics-check-stale_apply_leases")).toContainText("0");
  await expect(page.getByTestId("diagnostics-backfill")).toContainText(
    "Lifecycle events that cannot be reconstructed start here."
  );
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/35-diagnostics.png`, fullPage: true });
});
