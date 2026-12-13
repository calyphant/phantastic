import { deliveries } from "#lib/testing/api/fixtures/migrations.ts";
import { expectAxeClean } from "./axe.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";
import { page_, SHOTS } from "./migrations-shared.ts";

// Phase 6 task 87: Activity — events, verify and deliveries.

test.use({ deviceScaleFactor: SHOTS ? 2 : 1 });
test.beforeEach(async ({ request }) => resetMock(request));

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
