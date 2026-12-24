import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { deliveries } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./deliveries.fixture.svelte";

// Phase 6 task 78 (D30): the outbox lists each delivery with its status badge and filters, and
// Retry, Cancel and Dead-letter each send their own body with one idempotency key.

const WS = workspaces.owner.id;
const FAILED = deliveries.find((item) => item.status === "failed")!;
const PENDING = deliveries.find((item) => item.status === "pending")!;
let lastQuery: URLSearchParams | null = null;
let bodies: { route: string; body: Record<string, unknown> }[] = [];

beforeEach(async () => {
  lastQuery = null;
  bodies = [];
  worker.use(
    sessionFresh(),
    handle(
      op.listMigrationNotificationsApiV1MigrationsConnectionIdNotificationsGet,
      ({ request }) => {
        lastQuery = new URL(request.url).searchParams;
        return { items: [...deliveries].reverse(), total: deliveries.length, limit: 50, offset: 0 };
      }
    ),
    handle(
      op.retryMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdRetryPost,
      async ({ request }) => {
        bodies.push({ route: "retry", body: (await request.json()) as Record<string, unknown> });
        return { ...FAILED, status: "pending" as const };
      }
    ),
    handle(
      op.cancelMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdCancelPost,
      async ({ request }) => {
        bodies.push({ route: "cancel", body: (await request.json()) as Record<string, unknown> });
        return { ...PENDING, status: "cancelled" as const };
      }
    ),
    handle(
      op.deadLetterMigrationNotificationApiV1MigrationsConnectionIdNotificationsNotificationIdDeadLetterPost,
      async ({ request }) => {
        bodies.push({
          route: "dead-letter",
          body: (await request.json()) as Record<string, unknown>,
        });
        return { ...FAILED, status: "dead_lettered" as const };
      }
    )
  );
});

const show = () => render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID });

describe("Deliveries", () => {
  it("lists each delivery with a status badge", async () => {
    const screen = await show();
    for (const delivery of deliveries) {
      await expect.element(page.getByTestId(`delivery-${delivery.id}`)).toBeVisible();
    }
    await expect.element(page.getByTestId(`delivery-${FAILED.id}`)).toHaveTextContent("Failed");
    await expect
      .element(page.getByTestId(`delivery-${FAILED.id}`))
      .toHaveTextContent("SMTP connection refused");
    await expect
      .element(page.getByTestId("delivery-showing"))
      .toHaveTextContent("6 of 6 deliveries");
    await expectNoAxeViolations(screen.container);
  });

  it("sends the status filter to the server", async () => {
    await show();
    await page.getByTestId("delivery-filter-status").click();
    await page.getByRole("option", { name: "Failed" }).click();
    await expect.poll(() => lastQuery?.get("status")).toBe("failed");
  });

  it("sends the channel filter to the server", async () => {
    await show();
    await page.getByTestId("delivery-filter-channel").click();
    await page.getByRole("option", { name: "Email" }).click();
    await expect.poll(() => lastQuery?.get("channel")).toBe("email");
  });

  it("retries a failed delivery with a next attempt and one idempotency key", async () => {
    await show();
    await page.getByTestId(`delivery-retry-${FAILED.id}`).click();
    const at = page.getByTestId("delivery-retry-at");
    await expect
      .poll(() => (at.element() as HTMLInputElement).value)
      .toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    await at.fill("2026-11-12T09:30");
    await page.getByTestId("delivery-submit").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]?.route).toBe("retry");
    expect(bodies[0]?.body.next_attempt_at).toBe("2026-11-12T09:30:00.000Z");
    expect(typeof bodies[0]?.body.idempotency_key).toBe("string");
    expect(String(bodies[0]?.body.idempotency_key).length).toBeGreaterThanOrEqual(8);
  });

  it("cancels a pending delivery with a reason", async () => {
    await show();
    await page.getByTestId(`delivery-cancel-${PENDING.id}`).click();
    await page.getByTestId("delivery-reason").fill("The approval was withdrawn.");
    await page.getByTestId("delivery-submit").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]?.route).toBe("cancel");
    expect(bodies[0]?.body.reason).toBe("The approval was withdrawn.");
    expect(typeof bodies[0]?.body.idempotency_key).toBe("string");
  });

  it("dead-letters a failed delivery with a reason", async () => {
    await show();
    await page.getByTestId(`delivery-dead-letter-${FAILED.id}`).click();
    await page.getByTestId("delivery-reason").fill("The mailbox no longer exists.");
    await page.getByTestId("delivery-submit").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]?.route).toBe("dead-letter");
    expect(bodies[0]?.body.reason).toBe("The mailbox no longer exists.");
    expect(typeof bodies[0]?.body.idempotency_key).toBe("string");
  });

  it("keeps the submit disabled without a reason", async () => {
    await show();
    await page.getByTestId(`delivery-cancel-${PENDING.id}`).click();
    await expect.element(page.getByTestId("delivery-submit")).toBeDisabled();
  });
});
