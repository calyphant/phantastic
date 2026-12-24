import { migrationId } from "#lib/testing/api/fixtures/migrations.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";
import { centre, page_, SHOTS, slidePanel } from "./migrations-shared.ts";

// Phase 6 task 84: the detail page — the tabs, resolve with rebase, a split, convert to
// rename, approvals requested, approved and rejected, export, and a new migration created
// and opened.

test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });
test.beforeEach(async ({ request }) => resetMock(request));

test("opens a migration's page with its SQL and History", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await page.getByRole("link", { name: "Add order note" }).click();
  await expect(page.getByTestId("migration-header")).toContainText("already exists");
  await expect(page.getByTestId("sql-tab")).toContainText("ADD COLUMN note_205");
  await expect(page.getByTestId("execution-status")).toHaveText("failed");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/12-detail-sql.png` });
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page).toHaveURL(/\?tab=history$/);
  await expect(page.getByTestId("history-tab")).toContainText("Migration apply failed");
  await expect(page.getByTestId("history-tab")).toContainText("Migration created");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/13-detail-history.png` });
});

test("a baseline has no down SQL, and an unknown id is a 404", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(203)}`);
  await expect(page.getByTestId("no-down-sql")).toBeVisible();
  // The record says it cannot be rolled back, and why (2026-12-13).
  await expect(page.getByTestId("reversibility")).toContainText("Cannot be rolled back");
  await expect(page.getByTestId("reversibility")).toContainText(
    "Baseline migrations cannot be rolled back."
  );
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/64-detail-baseline-reversibility.png` });
  const missing = await page.goto(`${page_}/a0000000-0000-4000-8000-00000000ffff`);
  expect(missing?.status()).toBe(404);
});

test("a conflicted migration's Conflicts tab shows the server's report", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(209)}`);
  await page.getByRole("link", { name: "Conflicts", exact: true }).click();
  await expect(page).toHaveURL(/\?tab=conflicts$/);
  await expect(page.getByTestId("conflict-card")).toContainText("Blocks apply");
  await expect(page.getByTestId("conflict-with")).toContainText("Billing change 10");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/18-detail-conflicts.png`, fullPage: true });
  // A migration without a conflict has no Conflicts tab, and its link opens SQL.
  await page.goto(`${page_}/${migrationId(205)}?tab=conflicts`);
  await expect(page.getByTestId("sql-tab")).toBeVisible();
  await expect(page.getByRole("link", { name: "Conflicts", exact: true })).toHaveCount(0);
});

test("resolves a conflict by rebasing onto a pending migration", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(209)}?tab=conflicts`);
  await page.getByTestId("conflicts-resolve").click();
  const panel = slidePanel(page);
  await expect(panel.getByTestId("resolve-panel")).toBeVisible();
  await panel.getByTestId("resolve-target").click();
  await page.getByRole("option", { name: /Drop legacy carts/ }).click();
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/19-resolve-panel.png` });
  await panel.getByTestId("resolve-send").click();
  await expect(page.getByText("Conflict resolved for")).toBeVisible();
  // The row no longer reports a conflict, so its Conflicts tab is gone.
  await expect(page.getByRole("link", { name: "Conflicts", exact: true })).toHaveCount(0);
});

test("converts a conflict to the server's rename suggestion", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(209)}?tab=conflicts`);
  await page.getByTestId("conflicts-resolve").click();
  const panel = slidePanel(page);
  await expect(panel.getByTestId("resolve-panel")).toBeVisible();
  await page.getByRole("radio", { name: /Convert to rename/ }).click();
  await expect(panel.getByTestId("rename-suggestions")).toBeVisible();
  await panel.getByTestId("rename-0").getByRole("radio").click();
  await expectAxeClean(page);
  await panel.getByTestId("resolve-send").click();
  await expect(page.getByText("Conflict resolved for")).toBeVisible();
  // The row no longer reports a conflict, so its Conflicts tab is gone.
  await expect(page.getByRole("link", { name: "Conflicts", exact: true })).toHaveCount(0);
});

test("splits a migration into named parts and opens the first", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(209)}`);
  await page.getByTestId(`row-actions-${migrationId(209)}`).click();
  await page.getByTestId("row-split").click();
  const panel = slidePanel(page);
  await panel.getByTestId("split-label-0").fill("Add email_address");
  await panel.getByTestId("split-label-1").fill("Backfill and drop email");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/20-split-panel.png` });
  await panel.getByTestId("split-send").click();
  await expect(page.getByText("Split into 2 migrations.")).toBeVisible();
  await expect(page.getByTestId("migration-header")).toContainText("Add email_address");
  await expect(page.getByTestId("sql-tab")).toContainText("ADD COLUMN email_address");
});

test("writes a migration: validate, then create, then its page", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("new-migration-link").click();
  await expect(page.getByTestId("new-migration")).toBeVisible();
  await page.getByTestId("new-label").fill("Add order priority");
  const up = page.getByTestId("new-up-sql").getByRole("textbox");
  await up.click();
  await page.keyboard.type("ALTR TABLE public.orders ADD COLUMN priority int;");
  await expect(page.getByTestId("new-create")).toBeDisabled();
  await page.getByTestId("new-validate").click();
  await expect(page.getByTestId("new-invalid")).toContainText("syntax error");
  await up.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("ALTER TABLE public.orders ADD COLUMN priority int;");
  await page.getByTestId("new-validate").click();
  await expect(page.getByTestId("new-valid")).toBeVisible();
  await expect(page.getByTestId("new-no-down")).toBeVisible();
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/21-new-migration.png`, fullPage: true });
  await page.getByTestId("new-create").click();
  await expect(page.getByTestId("migration-header")).toContainText("Add order priority");
  await expect(page.getByTestId("no-down-sql")).toBeVisible();
});

test("exports a migration and explains its conflicts as advisory", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(209)}?tab=conflicts`);
  await page.getByTestId("explain-send").click();
  await expect(page.getByTestId("explain-answer")).toContainText("Advisory");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/22-explain.png` });
  await page.getByTestId(`row-actions-${migrationId(209)}`).click();
  const download = page.waitForEvent("download");
  await page.getByTestId("row-export").click();
  expect((await download).suggestedFilename()).toBe("20261101000209_migration.py");
});

test("lists approval requests and reviews one to approved", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page
    .getByRole("navigation", { name: "Migrations sections" })
    .getByRole("link", { name: "Approvals" })
    .click();
  await expect(page.getByTestId("approval-row")).toHaveCount(1);
  await expect(page.getByTestId("approval-row")).toContainText("1 of 2 approvals");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/23-approvals-list.png` });
  await page.getByLabel("Status").click();
  await page.getByRole("option", { name: "Approved" }).click();
  await expect(page).toHaveURL(/status=approved/);
  await expect(page.getByText("No approval requests match")).toBeVisible();
  await page.getByLabel("Status").click();
  await page.getByRole("option", { name: "Waiting for reviewers" }).click();
  await page.getByRole("link", { name: "Open migration" }).click();
  await expect(page).toHaveURL(/tab=approval/);
  await expect(page.getByTestId("approval-status")).toHaveText("Waiting for reviewers");
  await expect(page.getByTestId("approval-comment")).toContainText("Cleo Editor");
  await page.getByLabel("Your comment").fill("Export finished; good to go from my side.");
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByTestId("approval-comment")).toHaveCount(2);
  await expectAxeClean(page);
  if (SHOTS) {
    await centre(page, "approval-review");
    await page.screenshot({ path: `${SHOTS}/24-approval-pending.png` });
  }
  await page.getByTestId("approval-approve").click();
  await expect(page.getByTestId("approval-status")).toHaveText("Approved");
  await expect(page.getByTestId("approval-reviewer")).toHaveCount(2);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/25-approval-approved.png` });
});

test("requests approval for a migration that needs one", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(206)}?tab=approval`);
  await page.getByTestId("approval-cancel-open").click();
  await page.getByLabel("Why you are cancelling").fill("The table is still read by billing.");
  await page.getByTestId("approval-cancel-send").click();
  await expect(page.getByTestId("approval-status")).toHaveText("Cancelled");
  await page.getByTestId("approval-request-open").click();
  await page
    .getByLabel("Why it needs review")
    .fill("Billing moved off the table; dropping it now.");
  await page.getByLabel("Bea Admin").click();
  await expectAxeClean(page);
  if (SHOTS) {
    await centre(page, "approval-request-form");
    await page.screenshot({ path: `${SHOTS}/26-approval-request.png` });
  }
  await page.getByTestId("approval-request-send").click();
  await expect(page.getByTestId("approval-status")).toHaveText("Waiting for reviewers");
  // Ada asked, and the policy does not allow self-approval: Approve is not offered.
  await expect(page.getByTestId("approval-self-hidden")).toBeVisible();
  await expect(page.getByTestId("approval-approve")).toHaveCount(0);
});

test("rejects an approval request with a reason", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(206)}?tab=approval`);
  await expect(page.getByTestId("approval-status")).toHaveText("Waiting for reviewers");
  await page.getByLabel("Review comment").fill("This drop is too broad for this release.");
  await page.getByTestId("approval-reject").click();
  await expect(page.getByTestId("approval-status")).toHaveText("Rejected");
  await expectAxeClean(page);
});
