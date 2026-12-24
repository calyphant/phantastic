import { readOnlyConnection } from "#lib/testing/api/fixtures/connections.ts";
import { migrationId } from "#lib/testing/api/fixtures/migrations.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";
import { page_, SHOTS, slidePanel, socketOpen, WS } from "./migrations-shared.ts";

// Phase 6 task 83: Apply — a queued apply finished by its frame, each gate, a confirmation
// from a 409 token and from a challenge, a backup step, force apply, apply all, a rollback,
// and a read-only connection.

test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });
test.beforeEach(async ({ request }) => resetMock(request));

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
  const panel = slidePanel(page);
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
  const panel = slidePanel(page);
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
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await socketOpen(request);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  // Baseline 203 freezes rows 1..202 (ROLLBACK_BLOCKED_BY_BASELINE), so apply row 205 first to
  // put a second rollbackable row above row 204 on main.
  const head = migrationId(205);
  await page.getByTestId(`row-actions-${head}`).click();
  await page.getByTestId("row-apply").click();
  const panel = slidePanel(page);
  await panel.getByTestId("apply-send").click();
  await expect(panel.getByTestId("apply-done")).toBeVisible({ timeout: 10_000 });
  await panel.getByRole("button", { name: "Close panel" }).click();
  await expect(panel).toHaveCount(0);
  const id = migrationId(204);
  await page.getByTestId(`row-actions-${id}`).click();
  await page.getByTestId("row-rollback").click();
  const rollbackPanel = slidePanel(page);
  await rollbackPanel.getByTestId("rollback-reason").fill("Hotfix for INC-42");
  await rollbackPanel.getByTestId("rollback-run").click();
  const alert = rollbackPanel.getByTestId("revert-blocked");
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("A later migration is still applied.");
  await expect(alert).toContainText("Roll back 20261101000205 first, then retry");
  await expectAxeClean(page);
});

test("names what an apply waits for, in the server's words", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  // Row 207 waits for an earlier migration; the panel lists the gates and the refusal links back.
  await page.getByTestId(`row-actions-${migrationId(207)}`).click();
  await page.getByTestId("row-apply").click();
  const panel = slidePanel(page);
  await expect(panel.getByTestId("apply-gates")).toContainText(
    "1 earlier migration must apply first"
  );
  await expect(panel.getByTestId("apply-send")).toBeDisabled();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/11-apply-gates.png` });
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
  const panel = slidePanel(page);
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

// A confirmation from a challenge (D11): row 206 is destructive, and its review gate is the
// only thing in the way. Approving it first leaves the 409 challenge as the one step left,
// so the confirm dialog's token is what runs the apply.
test("confirms a destructive apply with the challenge token, then it applies by frame", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${page_}/${migrationId(206)}?tab=approval`);
  await expect(page.getByTestId("approval-status")).toHaveText("Waiting for reviewers");
  await page.getByTestId("approval-approve").click();
  await expect(page.getByTestId("approval-status")).toHaveText("Approved");
  await page.goto(page_);
  await socketOpen(request);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  const id = migrationId(206);
  await page.getByTestId(`row-actions-${id}`).click();
  await page.getByTestId("row-apply").click();
  const panel = slidePanel(page);
  await expect(panel.getByTestId("apply-panel")).toContainText("DROP TABLE public.legacy_carts");
  await panel.getByTestId("apply-send").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("DROP TABLE public.legacy_carts");
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(panel.getByTestId("apply-queued")).toBeVisible();
  await expect(panel.getByTestId("apply-done")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId(`row-${id}`)).toHaveAttribute("data-status", "applied");
  await expectAxeClean(page);
});

// A backup step (D12): row 208's backup is required and missing, and nothing else gates it,
// so the send answers BACKUP_REQUIRED and the panel offers backing up now.
test("applies a row whose backup is missing, through the backup step", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(page_);
  await socketOpen(request);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  const id = migrationId(208);
  await page.getByTestId(`row-actions-${id}`).click();
  await page.getByTestId("row-apply").click();
  const panel = slidePanel(page);
  await expect(panel.getByTestId("apply-panel")).toContainText("Backfill invoice totals");
  await panel.getByTestId("apply-send").click();
  await expect(panel.getByTestId("backup-step")).toBeVisible();
  await panel.getByTestId("backup-auto").click();
  await expect(panel.getByTestId("apply-queued")).toBeVisible();
  await expect(panel.getByTestId("apply-done")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId(`row-${id}`)).toHaveAttribute("data-status", "applied");
  await expectAxeClean(page);
});

// Force apply (D14): the one-shot refusal puts row 208 behind a 409, the force dialog takes
// the reason, and the backup step follows the force because the row still needs one.
test("force-applies a refused row, then backs up and applies it", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const refused = await request.post("http://localhost:4174/__mock/migrations/apply-refusal", {
    data: { code: "OUTSIDE_APPLY_WINDOW" },
  });
  expect(refused.status()).toBe(204);
  await page.goto(page_);
  await socketOpen(request);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  const id = migrationId(208);
  await page.getByTestId(`row-actions-${id}`).click();
  await page.getByTestId("row-apply").click();
  const panel = slidePanel(page);
  await panel.getByTestId("apply-send").click();
  await expect(panel.getByTestId("apply-blocked")).toBeVisible();
  await expect(panel.getByTestId("apply-blocked")).toContainText("Outside the apply window.");
  await panel.getByTestId("force-open").click();
  const dialog = page.getByRole("alertdialog");
  await page.getByTestId("force-reason").fill("   ");
  await expect(dialog.getByRole("button", { name: "Force apply" })).toBeDisabled();
  await page.getByTestId("force-reason").fill("  Hotfix for INC-42 ");
  await dialog.getByRole("button", { name: "Force apply" }).click();
  await expect(panel.getByTestId("backup-step")).toBeVisible();
  await panel.getByTestId("backup-auto").click();
  await expect(panel.getByTestId("apply-queued")).toBeVisible();
  await expect(panel.getByTestId("apply-done")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId(`row-${id}`)).toHaveAttribute("data-status", "applied");
  await expectAxeClean(page);
});

test("a read-only connection disables Apply in the row menu", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`/w/${WS}/c/${readOnlyConnection.id}/migrations`);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await page.getByTestId(`row-actions-${migrationId(207)}`).click();
  const apply = page.getByTestId("row-apply");
  await expect(apply).toBeDisabled();
  await expect(apply).toContainText("This connection's database role is read-only");
  await expect(page.getByTestId("apply-all-open")).toBeDisabled();
  // The open menu is a portal outside every landmark, so axe flags it; close it before
  // the axe check. The disabled-Apply assertions above already ran while it was open.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("row-apply")).toHaveCount(0);
  await expectAxeClean(page);
});
