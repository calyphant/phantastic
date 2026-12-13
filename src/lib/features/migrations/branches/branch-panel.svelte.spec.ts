import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationSeriesActivateResponse } from "#lib/api/index.ts";
import {
  SERIES,
  seriesById,
  seriesSimulation,
  seriesTree,
  ungovernedPolicy,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./branch-panel.fixture.svelte";

// Phase 6 task 59 (D25, D26): the panel walks each action's body — simulate, compare, promote,
// make active, rename, retention hold, archive/restore, delete — and `SERIES_HAS_CHILD_BRANCHES`
// shows its message.

const WS = workspaces.owner.id;
const BILLING = seriesById(SERIES.billing.id);
const MAIN = seriesById(SERIES.main.id);
type Body = Record<string, unknown>;
let bodies: Record<string, Body[]> = {};
let activateUrls: string[] = [];
let deleteCalls = 0;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const captureBody = async (request: { json(): Promise<unknown> }): Promise<Body> =>
  (await request.json().catch(() => ({}))) as Body;
const uuid = () => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

beforeEach(async () => {
  bodies = {};
  activateUrls = [];
  deleteCalls = 0;
  worker.use(
    sessionFresh(),
    // The Promote dialog reads its targets and schemas when it opens (task 66); the panel's
    // own tests only open it, so empty lists are enough here.
    handle(op.listPromotionEnvironmentsApiV1MigrationsEnvironmentsGet, () => ({
      items: [],
      total: 0,
    })),
    handle(op.listConnectionsApiV1ConnectionsGet, () => ({
      items: [],
      total: 0,
      limit: 100,
      offset: 0,
    })),
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, () => ({ schemas: ["public"] })),
    handle(
      op.simulateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdSimulatePost,
      async (info) => {
        (bodies.simulate ??= []).push((await info.request.json()) as Body);
        return structuredClone(seriesSimulation);
      }
    ),
    handle(op.updateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdPatch, async (info) => {
      (bodies.update ??= []).push(await captureBody(info.request));
      return structuredClone(BILLING);
    }),
    handle(
      op.archiveMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdArchivePost,
      async (info) => {
        (bodies.archive ??= []).push(await captureBody(info.request));
        return { ...structuredClone(BILLING), status: "archived" as const };
      }
    ),
    handle(
      op.restoreMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdRestorePost,
      async (info) => {
        (bodies.restore ??= []).push(await captureBody(info.request));
        return { ...structuredClone(BILLING), status: "active" as const };
      }
    ),
    handle(op.deleteMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdDelete, () => {
      deleteCalls += 1;
      return { series_id: BILLING.id, series_name: BILLING.name, status: "deleted" as const };
    }),
    handle(
      op.activateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdActivatePost,
      async ({ request }) => {
        activateUrls.push(request.url);
        const answer: MigrationSeriesActivateResponse = {
          new_series: structuredClone(BILLING),
          previous_series: structuredClone(MAIN),
          pending_count: BILLING.pending_count ?? 0,
          warnings: ["Switching changes the branch for everyone."],
        };
        return json(200, answer);
      }
    )
  );
  await page.viewport(1440, 900);
});

const show = (series: typeof BILLING, role: "owner" | "admin" | "editor" | "viewer" = "admin") =>
  render(Fixture, {
    workspaceId: WS,
    connectionId: CONNECTION_ID,
    series,
    tree: seriesTree,
    role,
    policy: ungovernedPolicy,
  });

describe("the panel (task 59)", () => {
  it("shows the fork point, counts and summaries", async () => {
    const screen = await show(BILLING);
    await expect
      .element(page.getByTestId("branch-panel-facts"))
      .toHaveTextContent("Forked from Migration 200");
    await expect
      .element(page.getByTestId("branch-panel-facts"))
      .toHaveTextContent("10 pending, 0 applied, 0 failed");
    await expect.element(page.getByTestId("branch-panel-facts")).toHaveTextContent("No conflicts");
    await expect
      .element(page.getByTestId("branch-panel-facts"))
      .toHaveTextContent("No approvals pending");
    await expectNoAxeViolations(screen.container);
  });

  it("simulates with an empty body and never claims more than the partial answer", async () => {
    await show(BILLING);
    await page.getByTestId("branch-panel-simulate").click();
    await expect
      .element(page.getByTestId("branch-panel-simulation"))
      .toHaveTextContent("Partial projection");
    await expect
      .element(page.getByTestId("branch-panel-simulation"))
      .toHaveTextContent("CREATE EXTENSION is not projected");
    await expect
      .element(page.getByTestId("branch-panel-simulation"))
      .toHaveTextContent("One statement could not be projected");
    expect(bodies.simulate).toEqual([{}]);
  });

  it("links Compare with… to the compare page for the chosen target", async () => {
    await show(BILLING);
    const href = page.getByTestId("branch-panel-compare").elements()[0]?.getAttribute("href");
    expect(href).toContain("migrations/branches/compare");
    expect(href).toContain(`source=${SERIES.billing.id}`);
    expect(href).toContain(`target=${SERIES.main.id}`);
    expect(href).not.toContain("undefined");
  });

  it("opens the Promote dialog for the branch", async () => {
    await show(BILLING);
    await page.getByTestId("branch-panel-promote").click();
    await expect.element(page.getByRole("dialog")).toHaveTextContent("Promote billing-v2");
  });

  it("makes the branch active with the key in the query", async () => {
    await show(BILLING);
    await page.getByTestId("branch-panel-make-active").click();
    await page.getByTestId("branch-panel-activate-confirm").click();
    await expect
      .element(page.getByTestId("branch-panel-activation"))
      .toHaveTextContent("Pending migrations joining billing-v2: 10");
    expect(activateUrls).toHaveLength(1);
    expect(new URL(activateUrls[0]!).searchParams.get("idempotency_key")).toBeTruthy();
  });

  it("renames with only the changed fields and a fresh key", async () => {
    const screen = await show(BILLING);
    await page.getByTestId("branch-panel-name").fill("billing-v3");
    await page.getByTestId("branch-panel-description").fill("Billing, third try.");
    await page.getByTestId("branch-panel-save").click();
    await expect
      .element(page.getByTestId("branch-panel-notice"))
      .toHaveTextContent("Branch saved.");
    expect(bodies.update).toHaveLength(1);
    const body = bodies.update![0]!;
    expect(body.idempotency_key).toMatch(uuid());
    expect(Object.keys(body).sort()).toEqual(["description", "idempotency_key", "name"]);
    expect(body.name).toBe("billing-v3");
    expect(body.description).toBe("Billing, third try.");
    await expectNoAxeViolations(screen.container);
  });

  it("refuses an empty name without a request", async () => {
    await show(BILLING);
    await page.getByTestId("branch-panel-name").fill("");
    await expect.element(page.getByTestId("branch-panel-save")).toBeDisabled();
    expect(bodies.update ?? []).toHaveLength(0);
  });

  it("sends the retention hold with a fresh key", async () => {
    await show(BILLING);
    await page.getByTestId("branch-panel-retention").click();
    await expect
      .element(page.getByTestId("branch-panel-notice"))
      .toHaveTextContent("Branch saved.");
    expect(bodies.update).toHaveLength(1);
    expect(bodies.update![0]!.retention_hold).toBe(true);
    expect(bodies.update![0]!.idempotency_key).toMatch(uuid());
  });

  it("archives with a fresh key", async () => {
    await show(BILLING);
    await page.getByTestId("branch-panel-archive").click();
    await expect
      .element(page.getByTestId("branch-panel-notice"))
      .toHaveTextContent("Branch archived.");
    expect(bodies.archive).toHaveLength(1);
    expect(bodies.archive![0]!.idempotency_key).toMatch(uuid());
  });

  it("restores an archived branch with a fresh key", async () => {
    await show({ ...BILLING, status: "archived" as const });
    await page.getByTestId("branch-panel-restore").click();
    await expect
      .element(page.getByTestId("branch-panel-notice"))
      .toHaveTextContent("Branch restored.");
    expect(bodies.restore).toHaveLength(1);
    expect(bodies.restore![0]!.idempotency_key).toMatch(uuid());
  });

  it("deletes after a confirm", async () => {
    await show(BILLING);
    await page.getByTestId("branch-panel-delete").click();
    await expect.element(page.getByRole("dialog")).toHaveTextContent("Delete billing-v2?");
    await page.getByTestId("branch-panel-delete-confirm").click();
    await expect
      .element(page.getByTestId("branch-panel-notice"))
      .toHaveTextContent("Branch deleted.");
    expect(deleteCalls).toBe(1);
  });

  it("disables Delete for the active branch", async () => {
    await show(MAIN);
    await expect.element(page.getByTestId("branch-panel-delete")).toBeDisabled();
    await expect
      .element(page.getByTestId("branch-panel-delete-why"))
      .toHaveTextContent("The active branch cannot be deleted.");
  });

  it("shows the server's message when the branch has child branches", async () => {
    worker.use(
      handle(op.deleteMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdDelete, () =>
        problem(409, {
          code: "SERIES_HAS_CHILD_BRANCHES",
          detail: {
            code: "SERIES_HAS_CHILD_BRANCHES",
            message: "billing-v2 has child branches.",
          },
        })
      )
    );
    await show(BILLING);
    await page.getByTestId("branch-panel-delete").click();
    await page.getByTestId("branch-panel-delete-confirm").click();
    await expect
      .element(page.getByTestId("branch-panel-error"))
      .toHaveTextContent("billing-v2 has child branches.");
    expect(deleteCalls).toBe(0);
  });

  it("hides the admin actions from a viewer, keeping Simulate and Compare", async () => {
    await show(BILLING, "viewer");
    expect(page.getByTestId("branch-panel-name").elements()).toHaveLength(0);
    expect(page.getByTestId("branch-panel-archive").elements()).toHaveLength(0);
    expect(page.getByTestId("branch-panel-delete").elements()).toHaveLength(0);
    await expect.element(page.getByTestId("branch-panel-simulate")).toBeVisible();
    await expect.element(page.getByTestId("branch-panel-compare")).toBeVisible();
  });
});
