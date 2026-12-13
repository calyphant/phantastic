import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { activityEvents } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { activityEntry, eventTypeLabel } from "./events.ts";
import Fixture from "./event-log.fixture.svelte";

// Phase 6 task 76 (D30): the event log renders each union member, filters by type, actor and
// dates, sorts and pages on the server, shows a legacy row as recorded and lists redacted fields.

const WS = workspaces.owner.id;
let lastQuery: URLSearchParams | null = null;

beforeEach(async () => {
  lastQuery = null;
  worker.use(
    sessionFresh(),
    handle(op.listMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsGet, ({ request }) => {
      const url = new URL(request.url);
      lastQuery = url.searchParams;
      const items = [...activityEvents].reverse();
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const pageItems = items.slice(offset, offset + limit);
      return { items: pageItems, total: items.length, limit, offset };
    })
  );
});

const show = (role: "owner" | "viewer" = "owner") =>
  render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID, role });

describe("EventLog", () => {
  it("renders each union member in the fixture", async () => {
    const screen = await show();
    for (const event of activityEvents) {
      const entry = activityEntry(event);
      await expect.element(page.getByTestId(`event-${entry.id}`)).toBeVisible();
      await expect.element(page.getByTestId(`event-${entry.id}`)).toHaveTextContent(entry.label);
    }
    await expect.element(page.getByTestId("event-showing")).toHaveTextContent("46 of 46 events");
    await expectNoAxeViolations(screen.container);
  });

  it("shows a legacy row as recorded, with its stored payload", async () => {
    await show();
    const legacy = activityEvents.map(activityEntry).find((entry) => entry.recorded)!;
    const row = page.getByTestId(`event-${legacy.id}`);
    await expect.element(row).toHaveTextContent("Recorded as stored");
    await expect.element(row).toHaveTextContent("Add audit events");
    await expect.element(row).toHaveTextContent("CREATE TABLE audit_events");
  });

  it("lists redacted fields on the row", async () => {
    await show();
    const redacted = activityEvents.map(activityEntry).find((entry) => entry.redacted.length > 0)!;
    await expect
      .element(page.getByTestId(`event-${redacted.id}`))
      .toHaveTextContent("Hidden by policy: payload.reason");
  });

  it("sends the type filter to the server", async () => {
    await show();
    await page.getByTestId("event-filter-type").click();
    await page.getByRole("option", { name: eventTypeLabel("migration_apply_failed") }).click();
    await page.getByTestId("event-filter-apply").click();
    await expect.poll(() => lastQuery?.get("event_type")).toBe("migration_apply_failed");
  });

  it("sends the actor and date filters to the server", async () => {
    await show();
    await page.getByTestId("event-filter-actor").fill("11111111-1111-4111-8111-111111111111");
    await page.getByTestId("event-filter-after").fill("2026-11-10");
    await page.getByTestId("event-filter-before").fill("2026-11-11");
    await page.getByTestId("event-filter-apply").click();
    await expect
      .poll(() => lastQuery?.get("actor_id"))
      .toBe("11111111-1111-4111-8111-111111111111");
    await expect.poll(() => lastQuery?.get("created_after")).toBe("2026-11-10T00:00:00.000Z");
    await expect.poll(() => lastQuery?.get("created_before")).toBe("2026-11-11T23:59:59.999Z");
  });

  it("sends sort field and direction to the server", async () => {
    await show();
    await page.getByTestId("event-sort-by").click();
    await page.getByRole("option", { name: "Type" }).click();
    await expect.poll(() => lastQuery?.get("sort_by")).toBe("event_type");
    await page.getByTestId("event-sort-direction").click();
    await page.getByRole("option", { name: "Oldest first" }).click();
    await expect.poll(() => lastQuery?.get("sort_direction")).toBe("asc");
  });

  it("pages with the server's offset", async () => {
    // A second handler answers two rows a page, so Load more fetches the next offset.
    worker.use(
      handle(
        op.listMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsGet,
        ({ request }) => {
          const url = new URL(request.url);
          lastQuery = url.searchParams;
          const items = [...activityEvents].reverse();
          const offset = Number(url.searchParams.get("offset") ?? 0);
          return { items: items.slice(offset, offset + 2), total: items.length, limit: 2, offset };
        }
      )
    );
    await show();
    await expect.element(page.getByTestId("event-showing")).toHaveTextContent("2 of 46 events");
    await page.getByTestId("event-load-more").click();
    await expect.element(page.getByTestId("event-showing")).toHaveTextContent("4 of 46 events");
    expect(lastQuery?.get("offset")).toBe("2");
  });
});

describe("EventLog verify chain", () => {
  it("renders a broken chain with each break", async () => {
    worker.use(
      handle(op.verifyMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsVerifyGet, () => ({
        verified: false,
        events_checked: 46,
        breaks: [
          { event_id: "e0000000-0000-4000-8000-000000000002", code: "HASH_MISMATCH" as const },
          { event_id: "e0000000-0000-4000-8000-000000000005", code: "BROKEN_LINK" as const },
        ],
      }))
    );
    await show();
    await page.getByTestId("activity-verify-button").click();
    await expect.element(page.getByTestId("activity-verify-broken")).toBeVisible();
    await expect
      .element(page.getByTestId("activity-verify-checked"))
      .toHaveTextContent("46 events checked");
    await expect
      .element(page.getByTestId("activity-verify-break-e0000000-0000-4000-8000-000000000002"))
      .toHaveTextContent("Hash mismatch");
    await expect
      .element(page.getByTestId("activity-verify-break-e0000000-0000-4000-8000-000000000005"))
      .toHaveTextContent("Broken link");
  });

  it("renders a verified chain", async () => {
    worker.use(
      handle(op.verifyMigrationGovernanceEventsApiV1MigrationsConnectionIdEventsVerifyGet, () => ({
        verified: true,
        events_checked: 46,
        breaks: [],
      }))
    );
    await show();
    await page.getByTestId("activity-verify-button").click();
    await expect.element(page.getByTestId("activity-verify-verified")).toBeVisible();
    await expect
      .element(page.getByTestId("activity-verify-checked"))
      .toHaveTextContent("46 events checked");
  });

  it("offers no verify action to a viewer", async () => {
    await show("viewer");
    await expect.element(page.getByTestId("activity-verify")).not.toBeInTheDocument();
  });
});

describe("EventLog retention", () => {
  // Phase 6 task 79 (D30): the shared RetentionDialog sends the event route's body.
  it("sets retention with a hold, sending one idempotency key", async () => {
    const bodies: Record<string, unknown>[] = [];
    worker.use(
      handle(
        op.updateMigrationEventRetentionApiV1MigrationsConnectionIdEventsEventIdRetentionPatch,
        async ({ request }) => {
          bodies.push((await request.json()) as Record<string, unknown>);
          return {
            id: "e0000000-0000-4000-8000-000000000001",
            retained_until: null,
            retention_hold: true,
            updated: true,
          };
        }
      )
    );
    const first = activityEvents.map(activityEntry).at(-1)!;
    await show();
    await page.getByTestId(`event-retention-${first.id}`).click();
    await expect.element(page.getByTestId("retention-reason")).toBeVisible();
    await page.getByTestId("retention-reason").fill("Keep for the incident review");
    await page.getByTestId("retention-submit").click();
    await expect.element(page.getByTestId("retention-saved")).toBeVisible();
    expect(bodies.length).toBe(1);
    expect(bodies[0]?.reason).toBe("Keep for the incident review");
    expect(bodies[0]?.retention_hold).toBe(true);
    expect(bodies[0]?.retained_until).toBe(null);
    expect(typeof bodies[0]?.idempotency_key).toBe("string");
  });

  it("offers no retention action to a viewer", async () => {
    const first = activityEvents.map(activityEntry).at(-1)!;
    await show("viewer");
    await expect.element(page.getByTestId(`event-retention-${first.id}`)).not.toBeInTheDocument();
  });
});
