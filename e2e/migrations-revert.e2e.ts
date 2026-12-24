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
  await page.getByTestId("revert-load-more").click();
  await page.getByTestId("revert-target").click();
  // The chain after 203 is one row, 204: the baseline at 203 is the target, not in the chain.
  await page.getByRole("option", { name: "Migration 203 · 20261101000203" }).click();
  await page.getByTestId("revert-rollback-to-simulate").click();
  const simulation = page.getByTestId("revert-simulation");
  await expect(simulation.getByTestId("revert-simulation-hops")).toHaveText("1");
  await expect(simulation).toContainText("public.orders.note_204");
  await expect(simulation).toContainText("Unknown");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/55-rollback-to-simulate.png` });
  await page.getByTestId("revert-rollback-to-reason").fill("Hotfix for INC-42");
  await page.getByTestId("revert-rollback-to-run").click();
  await expect(page.getByTestId("revert-done")).toContainText("Rolled back to 20261101000203");
  // The rows after the target left the picker: the timeline shows the first one rolled back.
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId(`row-${migrationId(204)}`)).toContainText("Rolled back");
  await expectAxeClean(page);
});

test("rewinds to a target through the backup step", async ({ page, signedIn }) => {
  void signedIn;
  await page.goto(`${page_}/revert`);
  await page.getByTestId("revert-load-more").click();
  await page.getByTestId("revert-load-more").click();
  await page.getByTestId("revert-target").click();
  await page.getByRole("option", { name: "Migration 203 · 20261101000203" }).click();
  await page.getByTestId("revert-rewind-plan").click();
  const plan = page.getByTestId("revert-plan");
  await expect(plan.getByTestId("revert-plan-hops")).toHaveText("1");
  await expect(plan.getByTestId("revert-plan-reversibility")).toContainText(
    "Needs a snapshot to undo"
  );
  await expect(plan).toContainText("DROP COLUMN note_204");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/56-rewind-plan.png` });
  await page.getByTestId("revert-rewind-simulate").click();
  await expect(page.getByTestId("revert-simulation")).toBeVisible();
  // No apply goes out without a backup choice while the plan requires a snapshot.
  await expect(page.getByTestId("revert-rewind-run")).toHaveCount(0);
  await page.getByTestId("revert-rewind-reason").fill("Hotfix for INC-42");
  await page.getByTestId("backup-auto").click();
  await expect(page.getByTestId("revert-done")).toContainText("Rewind to 20261101000203 applied");
  // The new rewind migration is in the reloaded timeline.
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId(`row-${migrationId(901)}`)).toContainText(
    "Rewind to 20261101000203"
  );
  await expectAxeClean(page);
});

// A later baseline freezes the history (2026-12-13, backend question 92): rolling back to 198
// is refused with the baseline listed, and a single rollback of 200 offers the way past it.
test("a later baseline blocks the rollback and offers the way past it", async ({
  page,
  signedIn,
}) => {
  void signedIn;
  await page.goto(`${page_}/revert`);
  await page.getByTestId("revert-load-more").click();
  await page.getByTestId("revert-target").click();
  await page.getByRole("option", { name: "Migration 198 · 20261101000198" }).click();
  await page.getByTestId("revert-rollback-to-simulate").click();
  const error = page.getByTestId("revert-rollback-to-error");
  await expect(error).toContainText("20261101000203");
  await expect(page.getByTestId("revert-rollback-to-blockers")).toContainText(
    "Baseline migrations cannot be rolled back."
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/58-baseline-blocked.png` });
  // A single rollback of the head row meets the same refusal, with the revert-page offer.
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await page.getByTestId(`row-actions-${migrationId(200)}`).click();
  await page.getByTestId("row-rollback").click();
  await page.getByTestId("rollback-reason").fill("Hotfix for INC-42");
  await page.getByTestId("rollback-run").click();
  const blocked = page.getByTestId("revert-blocked");
  await expect(blocked).toHaveAttribute("data-code", "ROLLBACK_BLOCKED_BY_BASELINE");
  await expect(blocked).toContainText("A later baseline, 20261101000203, freezes this history.");
  await expect(blocked).toContainText("Restore a backup taken before the baseline");
  await expect(
    blocked.getByRole("link", { name: "Roll back to a target after the baseline" })
  ).toHaveAttribute("href", /\/migrations\/revert$/);
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/59-single-rollback-baseline.png` });
});

// The undo is a plain DROP TABLE (2026-12-13, issue #71): dependents refuse it, nothing drops.
test("dependents block a single rollback and offer the drop first", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const armed = await request.post("http://localhost:4174/__mock/migrations/dependents", {
    data: { migration_id: migrationId(204) },
  });
  expect(armed.status()).toBe(204);
  await page.goto(page_);
  await page.getByTestId("load-more").click();
  await page.getByTestId("load-more").click();
  await page.getByTestId(`row-actions-${migrationId(204)}`).click();
  await page.getByTestId("row-rollback").click();
  await page.getByTestId("rollback-reason").fill("Hotfix for INC-42");
  await page.getByTestId("rollback-run").click();
  const blocked = page.getByTestId("revert-blocked");
  await expect(blocked).toHaveAttribute("data-code", "ROLLBACK_BLOCKED_BY_DEPENDENTS");
  await expect(blocked).toContainText("Dependent objects block this rollback.");
  await expect(blocked).toContainText("Drop the dependent objects first, then retry");
  await expect(blocked).toContainText("Restore the pre-rollback backup");
  // Nothing was dropped: the row is still applied.
  await expect(page.getByTestId(`row-${migrationId(204)}`)).not.toContainText("Rolled back");
  await expectAxeClean(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/60-dependents-blocked.png` });
});

// A chain with a CREATE INDEX CONCURRENTLY rebuild cannot be rewound at all (2026-12-13):
// the plan is refused, and rollback-to to the same target is offered instead.
test("a rewind refused for a concurrent rebuild offers rollback-to", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const armed = await request.post("http://localhost:4174/__mock/migrations/concurrently", {
    data: { migration_id: migrationId(204) },
  });
  expect(armed.status()).toBe(204);
  await page.goto(`${page_}/revert`);
  await page.getByTestId("revert-load-more").click();
  await page.getByTestId("revert-load-more").click();
  await page.getByTestId("revert-target").click();
  await page.getByRole("option", { name: "Migration 203 · 20261101000203" }).click();
  await page.getByTestId("revert-rewind-plan").click();
  await expect(page.getByTestId("revert-rewind-plan-error")).toContainText(
    "CREATE INDEX CONCURRENTLY rebuild in 20261101000204"
  );
  await expect(page.getByTestId("revert-rewind-use-rollback-to")).toContainText(
    "Roll back to 20261101000203 instead"
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/61-rewind-refused.png` });
  await page.getByTestId("revert-rewind-use-rollback-to").click();
  await expect(page.getByTestId("revert-rollback-to-simulate")).toBeVisible();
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
