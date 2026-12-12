import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { diagnosticsReport, forceAudits } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./force-diagnostics.fixture.svelte";

// Phase 6 task 55: the force-apply log with its risk filter, both snapshots (null reads as
// "Not recorded"), and retention; the diagnostics with status, total and each check.

const WS = workspaces.owner.id;
const FIRST = forceAudits.items[0];
const SECOND = forceAudits.items[1];
type Body = Record<string, unknown>;
let queries: string[] = [];
let bodies: Body[] = [];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(async () => {
  queries = [];
  bodies = [];
  worker.use(
    sessionFresh(),
    handle(op.listMigrationForceAuditsApiV1MigrationsConnectionIdForceAuditsGet, ({ request }) => {
      queries.push(new URL(request.url).search);
      const risk = new URL(request.url).searchParams.get("risk_level");
      const items = risk
        ? forceAudits.items.filter((audit) => audit.risk_level === risk)
        : forceAudits.items;
      return json(200, { ...structuredClone(forceAudits), items, total: items.length });
    }),
    handle(
      op.updateForceAuditRetentionApiV1MigrationsConnectionIdForceAuditsAuditIdRetentionPatch,
      async ({ request }) => {
        bodies.push((await request.json()) as Body);
        return json(200, {
          id: FIRST.id,
          retained_until: null,
          retention_hold: true,
          updated: true,
        });
      }
    ),
    handle(op.getMigrationRolloutDiagnosticsApiV1MigrationsConnectionIdAdminDiagnosticsGet, () =>
      structuredClone(diagnosticsReport)
    )
  );
  await page.viewport(1440, 900);
});

const show = () => render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID });

describe("force-apply log and diagnostics", () => {
  it("lists each audit with reason, actor, risk and both snapshots", async () => {
    const screen = await show();
    const first = page.getByText("Emergency hotfix for production outage");
    await expect.element(first).toBeVisible();
    await expect
      .element(page.getByText("Release train could not wait for the window"))
      .toBeVisible();
    // A null snapshot reads as "Not recorded", twice on the first audit.
    const notRecorded = page.getByText("Not recorded");
    await expect.element(notRecorded.first()).toBeVisible();
    await expect
      .element(page.getByText("2 pending migrations change public.customers.email."))
      .toBeVisible();
    await expect.element(page.getByText("Approved: 1 of 1 approvals")).toBeVisible();
    // Each audit's risk is a labelled badge with an icon, never the wire value.
    await expect.element(page.getByText("Destructive")).toBeVisible();
    await expect.element(page.getByText("Risky")).toBeVisible();
    await expect.element(page.getByTestId("force-showing")).toHaveTextContent("Showing 2 of 2.");
    await expect.element(page.getByTestId("diagnostics-status")).toHaveTextContent("Warning");
    await expect.element(page.getByTestId("diagnostics-total")).toHaveTextContent("2 findings");
    await expectNoAxeViolations(screen.container);
  });

  it("filters by risk level, sending the filter", async () => {
    await show();
    await expect.element(page.getByText("Emergency hotfix for production outage")).toBeVisible();
    await page.getByTestId("force-risk-filter").click();
    await page.getByRole("option", { name: "Destructive", exact: true }).click();
    await expect
      .element(page.getByText("Release train could not wait for the window"))
      .not.toBeInTheDocument();
    await expect.element(page.getByTestId("force-showing")).toHaveTextContent("Showing 1 of 1.");
    expect(queries.some((query) => query.includes("risk_level=destructive"))).toBe(true);
  });

  it("sets retention with a hold, sending one idempotency key", async () => {
    await show();
    await page.getByTestId(`force-retention-${FIRST.id}`).click();
    await expect.element(page.getByRole("dialog")).toHaveTextContent("Retention for this audit");
    await page.getByTestId("force-retention-reason").fill("Legal hold for the outage review");
    await page.getByTestId("force-retention-submit").click();
    await expect
      .element(page.getByTestId("force-retention-saved"))
      .toHaveTextContent("Retention updated.");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.reason).toBe("Legal hold for the outage review");
    expect(bodies[0]?.retention_hold).toBe(true);
    expect(bodies[0]?.retained_until).toBe(null);
    expect(typeof bodies[0]?.idempotency_key).toBe("string");
  });

  it("sets retention until a date when the hold is off", async () => {
    await show();
    await page.getByTestId(`force-retention-${SECOND.id}`).click();
    await page.getByTestId("force-retention-hold").click();
    await page.getByTestId("force-retention-until").fill("2027-01-15");
    await page.getByTestId("force-retention-reason").fill("Keep until the audit closes");
    await page.getByTestId("force-retention-submit").click();
    await expect
      .element(page.getByTestId("force-retention-saved"))
      .toHaveTextContent("Retention updated.");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.retention_hold).toBe(null);
    expect(bodies[0]?.retained_until).toBe("2027-01-15T00:00:00.000Z");
  });

  it("shows every diagnostic check, findings by id first, and backfill safety", async () => {
    await show();
    const orphaned = page.getByTestId("diagnostics-check-orphaned_series_ids");
    await expect.element(orphaned).toHaveTextContent("Orphaned series");
    await expect.element(orphaned).toHaveTextContent("g0000000-0000-4000-8000-000000000001");
    await expect.element(orphaned).toHaveTextContent("migration_series_missing");
    const expired = page.getByTestId("diagnostics-check-expired_approvals_not_marked_expired");
    await expect.element(expired).toHaveTextContent("Expired approvals not marked expired");
    await expect.element(expired).toHaveTextContent("d0000000-0000-4000-8000-000000000002");
    // The expiry is a formatted date with a human label, never the raw ISO string.
    await expect.element(expired).toHaveTextContent("Expires");
    await expect.element(expired).toHaveTextContent("Dec 1, 2026");
    await expect.element(expired).not.toHaveTextContent("2026-12-01T00:00:00.000Z");
    const clean = page.getByTestId("diagnostics-check-stale_apply_leases");
    await expect.element(clean).toHaveTextContent("Stale apply leases");
    await expect.element(clean).toHaveTextContent("0");
    const backfill = page.getByTestId("diagnostics-backfill");
    await expect.element(backfill).toHaveTextContent("Backfill safety");
    await expect
      .element(backfill)
      .toHaveTextContent("Lifecycle events that cannot be reconstructed start here.");
  });
});
