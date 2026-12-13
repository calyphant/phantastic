import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { deliveries, migrationId, SERIES } from "#lib/testing/api/fixtures/migrations.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// Phase 6 tasks 19 to 26 and 31: the Timeline from the server load, Load more over 230 rows,
// "Database is here", the conflict banner, filters, Delete, and the lease banner.

const WS = workspaces.owner.id;
const CONN = readWriteConnection.id;
const page_ = `/w/${WS}/c/${CONN}/migrations`;
const SHOTS = process.env.MIGRATION_SHOTS;

// Screenshots a person reads are taken at twice the pixels.
test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });
test.beforeEach(async ({ request }) => resetMock(request));

const centre = (page: import("@playwright/test").Page, id: string) =>
  page
    .getByTestId(id)
    .evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

test("pages the timeline to the database marker, with the conflict banner", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await expect(page.getByRole("heading", { name: "Migrations", level: 1 })).toBeVisible();
  await expect(page.getByTestId("conflict-banner")).toContainText("2 pending migrations conflict");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Migrations", exact: true })).toHaveAttribute(
    "aria-current",
    "page"
  );
  // The first page is all applied, so the marker waits for the page that holds the boundary.
  await expect(page.getByTestId("database-here")).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/01-timeline-top.png` });
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId("load-more")).toHaveCount(0);
  const marker = page.getByTestId("database-here");
  await expect(marker).toBeVisible();
  await expect(page.getByTestId(`row-${migrationId(204)}`)).toContainText("Made outside Calyphant");
  await expectAxeClean(page);
  if (SHOTS) {
    await centre(page, "database-here");
    await page.screenshot({ path: `${SHOTS}/02-timeline-database-here.png` });
    await centre(page, `row-${migrationId(207)}`);
    await page.screenshot({ path: `${SHOTS}/03-timeline-pending.png` });
  }
});

test("filters hide rows in place and say how many", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await page.getByTestId("scope-all").click();
  await page.getByTestId("status-filter").click();
  await page.getByRole("option", { name: "Pending", exact: true }).click();
  await expect(page.getByTestId("hidden-count")).toContainText("hidden by the filters");
  await expect(page.getByTestId(`row-${migrationId(211)}`)).toContainText("billing-v2");
  await expect(page.getByTestId(`row-${migrationId(1)}`)).toHaveCount(0);
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/04-timeline-filtered.png`, fullPage: false });
});

test("deletes a failed migration through the confirmation", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  const id = migrationId(205);
  await page.getByTestId(`row-actions-${id}`).click();
  await page.getByTestId("row-delete").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete this migration?");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/05-delete-confirm.png` });
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTestId(`row-${id}`)).toHaveCount(0);
  // A rolled-back row offers no Delete.
  await expect(page.getByTestId(`row-actions-${migrationId(202)}`)).toHaveCount(0);
});

test("shows the lease banner while another apply holds the lease", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const held = await request.post("http://localhost:4174/__mock/migrations/lease", {
    data: { held: true },
  });
  expect(held.status()).toBe(204);
  await page.goto(page_);
  await expect(page.getByTestId("lease-banner")).toContainText("A migration is being applied");
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId(`row-${migrationId(224)}`).getByTestId("waits-for")).toContainText(
    "being applied"
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/06-lease-banner.png` });
});

test("the timeline at 390 px", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(page_);
  await expect(page.getByTestId("timeline-rows")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/07-timeline-mobile.png` });
});

async function socketOpen(request: import("@playwright/test").APIRequestContext) {
  await expect
    .poll(async () => {
      const snapshot = (await (
        await request.get(`http://localhost:4174/__mock/ws/${WS}`)
      ).json()) as {
        open: number;
      };
      return snapshot.open;
    })
    .toBeGreaterThan(0);
}

test("retries a failed migration: queued, then applied by its frame", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await socketOpen(request);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  const id = migrationId(205);
  await page.getByTestId(`row-actions-${id}`).click();
  await page.getByTestId("row-apply").click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByTestId("apply-panel")).toContainText("ALTER TABLE public.orders");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/08-apply-panel.png` });
  await panel.getByTestId("apply-send").click();
  await expect(panel.getByTestId("apply-queued")).toBeVisible();
  await expect(page.getByTestId("lease-banner")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/09-apply-queued.png` });
  await expect(panel.getByTestId("apply-done")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId(`row-${id}`)).toHaveAttribute("data-status", "applied");
  await expect(page.getByTestId("lease-banner")).toHaveCount(0);
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/10-apply-done.png` });
});

test("rolls back an applied row from its menu, then shows it rolled back", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  // Row 204 is the applied head on main: nothing rollback-able sits above it.
  const id = migrationId(204);
  await page.getByTestId(`row-actions-${id}`).click();
  await page.getByTestId("row-rollback").click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByTestId("rollback-panel")).toContainText("DROP COLUMN note_204");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/52-rollback-panel.png` });
  await panel.getByTestId("rollback-reason").fill("Hotfix for INC-42");
  await panel.getByTestId("rollback-run").click();
  await expect(panel.getByTestId("revert-done")).toBeVisible();
  await expect(page.getByTestId(`row-${id}`)).toContainText("Rolled back");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/53-rollback-done.png` });
});

test("refuses an out-of-order rollback, naming the head to roll back first", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  // Row 199 sits below applied rows on main; the head it must clear first is row 200.
  const id = migrationId(199);
  await page.getByTestId(`row-actions-${id}`).click();
  await page.getByTestId("row-rollback").click();
  const panel = page.getByRole("complementary");
  await panel.getByTestId("rollback-reason").fill("Hotfix for INC-42");
  await panel.getByTestId("rollback-run").click();
  const alert = panel.getByTestId("revert-blocked");
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("A later migration is still applied.");
  await expect(alert).toContainText("Roll back 20261101000200 first, then retry");
  await expectAxeClean(page);
});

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

test("names what an apply waits for, in the server's words", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  // Row 207 waits for an earlier migration; the panel lists the gates and the refusal links back.
  await page.getByTestId(`row-actions-${migrationId(207)}`).click();
  await page.getByTestId("row-apply").click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByTestId("apply-gates")).toContainText(
    "1 earlier migration must apply first"
  );
  await expect(panel.getByTestId("apply-send")).toBeDisabled();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/11-apply-gates.png` });
});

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
  const missing = await page.goto(`${page_}/a0000000-0000-4000-8000-00000000ffff`);
  expect(missing?.status()).toBe(404);
});

test("applies every pending migration with one confirmation, finished by frames", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await socketOpen(request);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId("load-more")).toHaveCount(0);
  await page.getByTestId("apply-all-open").click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByTestId("apply-all-count")).toContainText("13 pending migrations");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/14-apply-all-panel.png` });
  await panel.getByTestId("apply-all-send").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("DROP TABLE");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/15-apply-all-confirm.png` });
  await dialog.getByRole("button", { name: "Apply all" }).click();
  await expect(panel.getByTestId("apply-all-progress")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("lease-banner")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/16-apply-all-progress.png` });
  await expect(panel.getByTestId("apply-done")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId(`row-${migrationId(230)}`)).toHaveAttribute(
    "data-status",
    "applied"
  );
  await expect(page.getByTestId("apply-all-open")).toBeDisabled();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/17-apply-all-done.png` });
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
  const panel = page.getByRole("complementary");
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

test("splits a migration into named parts and opens the first", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(209)}`);
  await page.getByTestId(`row-actions-${migrationId(209)}`).click();
  await page.getByTestId("row-split").click();
  const panel = page.getByRole("complementary");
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
  await page.getByLabel("Status").selectOption("approved");
  await expect(page).toHaveURL(/status=approved/);
  await expect(page.getByText("No approval requests match")).toBeVisible();
  await page.getByLabel("Status").selectOption("pending");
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

// Phase 6 task 61, D25: billing into main, hard-blocked until every conflict is resolved.
test("compares two branches and keeps Merge blocked", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/branches/compare?source=${SERIES.billing.id}&target=${SERIES.main.id}`);
  await expect(page.getByTestId("branches-compare")).toBeVisible();
  await expect(page.getByTestId("branches-compare-merge-button")).toBeDisabled();
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/39-branches-compare.png`, fullPage: true });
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

// Phase 6 task 63: pick two timeline rows and the history-diff panel opens.
test("compares schema at two timeline points", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await page.getByTestId(`row-actions-${migrationId(200)}`).click();
  await page.getByRole("menuitem", { name: "Compare schema at these points" }).click();
  await page.getByTestId(`row-actions-${migrationId(205)}`).click();
  await page.getByRole("menuitem", { name: "Compare schema at these points" }).click();
  const panel = page.getByRole("complementary");
  await expect(panel.getByTestId("history-diff-panel")).toBeVisible();
  await expect(panel.getByText("1 change between the two points: 1 column added.")).toBeVisible();
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/41-history-diff-panel.png` });
});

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
type E2EPage = import("@playwright/test").Page;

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
  await expect(page.getByTestId("promotion-apply-drift-stale")).toBeVisible();
  await expect(page.getByTestId("promotion-apply-run")).toHaveCount(0);
  await page.getByTestId("promotion-apply-back-to-drift").click();
  await expect(page.getByTestId("promotion-step-drift")).toContainText("Current step");
  await expect(page.getByTestId("promotion-apply-run")).toHaveCount(0);
  // A fresh drift check moves the wizard back to Apply with the new epoch and checksum.
  await page.getByTestId("promotion-drift-run").click();
  await expect(page.getByTestId("promotion-step-apply")).toContainText("Current step");
  await expect(page.getByTestId("promotion-apply-run")).toBeVisible();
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

// Phase 6 tasks 75 to 79, D30: the Activity page — Events for everyone, Deliveries for owners
// and admins, the verify chain, the outbox actions and the shared retention dialog. A viewer
// sees Events only; that is proven by the `activityTabs` domain spec and the EventLog viewer
// specs, because the mock holds no connection in the viewer workspace to open the page against.
const activityPage = `${page_}/activity`;
const FAILED_DELIVERY = deliveries.find((item) => item.status === "failed")!;
const PENDING_DELIVERY = deliveries.find((item) => item.status === "pending")!;

test("shows the activity events, newest first", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(activityPage);
  await expect(page.getByRole("heading", { name: "Activity", level: 2 })).toBeVisible();
  await expect(page.getByTestId("activity-tabs")).toContainText("Events");
  await expect(page.getByTestId("activity-tabs")).toContainText("Deliveries");
  await expect(page.getByTestId("event-showing")).toContainText("46 of 46 events");
  // Newest first: the last fixture event, the legacy row, is on top, as recorded.
  const legacy = page.getByTestId("event-e0000000-0000-4000-8000-00000000002e");
  await expect(legacy).toContainText("Recorded as stored");
  await expect(legacy).toContainText("Add audit events");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/58-activity-events.png`, fullPage: true });
});

test("filters the event log by type, actor and dates, on the server", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(activityPage);
  await page.getByTestId("event-filter-type").click();
  await page.getByRole("option", { name: "Migration apply failed", exact: true }).click();
  await page.getByTestId("event-filter-apply").click();
  await expect(page.getByTestId("event-showing")).toContainText("1 of 1 events");

  await page.goto(activityPage);
  await page.getByTestId("event-filter-actor").fill("11111111-1111-4111-8111-111111111111");
  await page.getByTestId("event-filter-apply").click();
  await expect(page.getByTestId("event-showing")).not.toContainText("46 of 46 events");
  // The second event belongs to the other actor, so it is gone.
  await expect(page.getByTestId("event-e0000000-0000-4000-8000-000000000002")).toHaveCount(0);

  await page.goto(activityPage);
  await page.getByTestId("event-filter-after").fill("2026-11-11");
  await page.getByTestId("event-filter-apply").click();
  await expect(page.getByTestId("event-showing")).not.toContainText("46 of 46 events");
  await expect(page.getByTestId("event-e0000000-0000-4000-8000-000000000001")).toHaveCount(0);
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/59-activity-filters.png`, fullPage: true });
});

test("verifies the chain, and shows each break when it is broken", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(activityPage);
  await page.getByTestId("activity-verify-button").click();
  await expect(page.getByTestId("activity-verify-verified")).toBeVisible();
  await expect(page.getByTestId("activity-verify-checked")).toContainText("46 events checked");
  const broken = await request.post("http://localhost:4174/__mock/migrations/verify", {
    data: { broken: true },
  });
  expect(broken.status()).toBe(204);
  await page.getByTestId("activity-verify-button").click();
  await expect(page.getByTestId("activity-verify-broken")).toBeVisible();
  await expect(
    page.getByTestId("activity-verify-break-e0000000-0000-4000-8000-000000000002")
  ).toContainText("Hash mismatch");
  await expect(
    page.getByTestId("activity-verify-break-e0000000-0000-4000-8000-000000000005")
  ).toContainText("Broken link");
  await expectAxeClean(page);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/60-activity-verify-broken.png`, fullPage: true });
});

test("shows the deliveries outbox and retries a failed delivery", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${activityPage}?tab=deliveries`);
  await expect(page.getByTestId("delivery-showing")).toContainText("6 of 6 deliveries");
  const failed = page.getByTestId(`delivery-${FAILED_DELIVERY.id}`);
  await expect(failed).toContainText("Failed");
  await expect(failed).toContainText("SMTP connection refused");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/61-activity-deliveries.png`, fullPage: true });
  await page.getByTestId(`delivery-retry-${FAILED_DELIVERY.id}`).click();
  await page.getByTestId("delivery-retry-at").fill("2026-11-12T09:30");
  await page.getByTestId("delivery-submit").click();
  await expect(failed).toContainText("Pending");
  await expect(page.getByTestId(`delivery-retry-${FAILED_DELIVERY.id}`)).toHaveCount(0);
});

test("cancels a pending delivery and dead-letters a failed one", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${activityPage}?tab=deliveries`);
  await page.getByTestId(`delivery-cancel-${PENDING_DELIVERY.id}`).click();
  await page.getByTestId("delivery-reason").fill("The approval was withdrawn.");
  await page.getByTestId("delivery-submit").click();
  await expect(page.getByTestId(`delivery-${PENDING_DELIVERY.id}`)).toContainText("Cancelled");
  await page.getByTestId(`delivery-dead-letter-${FAILED_DELIVERY.id}`).click();
  await page.getByTestId("delivery-reason").fill("The mailbox no longer exists.");
  await page.getByTestId("delivery-submit").click();
  await expect(page.getByTestId(`delivery-${FAILED_DELIVERY.id}`)).toContainText("Dead-lettered");
  await expectAxeClean(page);
});

test("sets retention from an event and from a force audit", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(activityPage);
  await page
    .getByTestId(/event-retention-/)
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Retention for this event");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/62-activity-retention.png` });
  await page.getByTestId("retention-reason").fill("Keep for the incident review");
  await page.getByTestId("retention-submit").click();
  await expect(page.getByTestId("retention-saved")).toBeVisible();
  await page.getByTestId("retention-done").click();
  await page.goto(`${page_}/governance?tab=force`);
  await page
    .getByTestId(/force-retention-/)
    .first()
    .click();
  await expect(page.getByRole("dialog")).toContainText("Retention");
  await page.getByTestId("retention-reason").fill("Legal hold for the outage review");
  await page.getByTestId("retention-submit").click();
  await expect(page.getByTestId("retention-saved")).toBeVisible();
  await expectAxeClean(page);
});

test("the activity page at 390 px", async ({ page, signedIn }) => {
  void signedIn;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(activityPage);
  await expect(page.getByTestId("activity-events")).toBeVisible();
  let width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  await page.goto(`${activityPage}?tab=deliveries`);
  await expect(page.getByTestId("delivery-showing")).toBeVisible();
  width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/63-activity-mobile.png` });
});
