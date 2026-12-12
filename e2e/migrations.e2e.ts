import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { migrationId } from "#lib/testing/api/fixtures/migrations.ts";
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
