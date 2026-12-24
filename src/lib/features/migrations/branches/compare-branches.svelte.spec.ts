import "../../../../routes/layout.css";
import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import {
  SERIES,
  mergeConflictsBlocked,
  mergeConflictsReady,
  seriesById,
  seriesCompare,
  seriesTree,
  timeline,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./compare-branches.fixture.svelte";

// Phase 6 task 61 (D25): the compare page shows the common ancestor, the migrations only in
// each branch, the overlaps and the merge conflicts with a resolution each; Merge stays disabled
// while `can_merge` is false, and a merge with two resolutions sends the generated body.

const WS = workspaces.owner.id;
const BILLING = SERIES.billing.id;
const MAIN = SERIES.main.id;
type Body = Record<string, unknown>;
let bodies: Record<string, Body[]> = {};
const uuid = () => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const captureBody = async (request: { json(): Promise<unknown> }): Promise<Body> =>
  (await request.json().catch(() => ({}))) as Body;

const billingPending = (seriesById(BILLING).migrations ?? [])
  .filter((migration) => migration.execution_status === "pending")
  .map((migration) => migration.id);

const operationResponse = {
  comparison: structuredClone(seriesCompare),
  moved_migration_ids: billingPending,
  source_series: seriesById(BILLING),
  target_series: seriesById(MAIN),
  warnings: [],
};

beforeEach(async () => {
  bodies = {};
  worker.use(
    sessionFresh(),
    handle(op.getMigrationSeriesTreeApiV1MigrationsConnectionIdSeriesTreeGet, () =>
      structuredClone(seriesTree)
    ),
    handle(
      op.compareMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdCompareTargetSeriesIdGet,
      () => structuredClone(seriesCompare)
    ),
    handle(
      op.getSeriesMergeConflictsApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergeConflictsTargetSeriesIdGet,
      () => structuredClone(mergeConflictsBlocked)
    ),
    handle(
      op.mergeMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergePost,
      async (info) => {
        (bodies.merge ??= []).push(await captureBody(info.request));
        return structuredClone(operationResponse);
      }
    ),
    handle(
      op.rebaseMigrationSeriesApiV1MigrationsConnectionIdSeriesSourceSeriesIdRebasePost,
      async (info) => {
        (bodies.rebase ??= []).push(await captureBody(info.request));
        return structuredClone(operationResponse);
      }
    )
  );
  await page.viewport(1440, 900);
});

const open = (
  role: "owner" | "admin" | "editor" | "viewer" = "admin",
  sourceId: string | null = BILLING,
  targetId: string | null = MAIN
) =>
  render(Fixture, {
    workspaceId: WS,
    connectionId: CONNECTION_ID,
    sourceId,
    targetId,
    role,
  });

describe("the branch compare page (task 61)", () => {
  it("renders the comparison and disables Merge while can_merge is false", async () => {
    const screen = await open();
    await expect
      .element(page.getByTestId("branches-compare-header"))
      .toHaveTextContent("billing-v2");
    await expect
      .element(page.getByTestId("branches-compare-header"))
      .toHaveTextContent("Needs review");
    await expect
      .element(page.getByTestId("branches-compare-ancestor"))
      .toHaveTextContent(timeline[199]!.version);
    await expect.element(page.getByText("Only in billing-v2")).toBeVisible();
    await expect.element(page.getByText("Only in main")).toBeVisible();
    await expect
      .element(
        page.getByTestId("branches-compare-overlaps").getByText("public.customers.email", {
          exact: true,
        })
      )
      .toBeVisible();
    await expect
      .element(
        page.getByTestId("branches-compare-conflicts").getByText("public.customers.email", {
          exact: true,
        })
      )
      .toBeVisible();
    await expect.element(page.getByText("public.orders.note_206", { exact: true })).toBeVisible();
    await expect.element(page.getByTestId("branches-compare-merge-button")).toBeDisabled();
    await expect
      .element(page.getByText("Merging is blocked until the hard-blocked conflicts are resolved."))
      .toBeVisible();
    await expectNoAxeViolations(screen.container);
  });

  it("a merge with two resolutions sends the generated body", async () => {
    worker.use(
      handle(
        op.getSeriesMergeConflictsApiV1MigrationsConnectionIdSeriesSourceSeriesIdMergeConflictsTargetSeriesIdGet,
        () => structuredClone(mergeConflictsReady)
      )
    );
    await open();
    await page.getByTestId("branches-compare-resolution-0").click();
    await page.getByRole("option", { name: "Rebase" }).click();
    await page.getByTestId("branches-compare-resolution-1").click();
    await page.getByRole("option", { name: "Custom SQL" }).click();
    await page
      .getByTestId("branches-compare-resolution-sql-1")
      .fill("ALTER TABLE public.orders RENAME COLUMN note_206 TO note;");
    await page.getByTestId("branches-compare-merge-button").click();
    await expect
      .element(page.getByTestId("branches-compare-merge-result"))
      .toHaveTextContent(`Merged ${billingPending.length} migrations.`);
    expect(bodies.merge).toHaveLength(1);
    const body = bodies.merge![0]!;
    expect(body.target_series_id).toBe(MAIN);
    expect(body.mode).toBe("move");
    expect(body.idempotency_key).toMatch(uuid());
    expect(body.resolutions).toEqual([
      { conflict_id: "c0000000-0000-4000-8000-000000000001", strategy: "rebase" },
      {
        conflict_id: "c0000000-0000-4000-8000-000000000002",
        strategy: "custom_sql",
        custom_sql: "ALTER TABLE public.orders RENAME COLUMN note_206 TO note;",
      },
    ]);
  });

  it("rebase sends the target series and the chosen migration", async () => {
    const chosen = (seriesById(MAIN).migrations ?? [])[0];
    expect(chosen).toBeDefined();
    await open();
    await page.getByTestId("branches-compare-rebase-target").click();
    await page.getByRole("option", { name: `${chosen!.version} — ${chosen!.label}` }).click();
    await page.getByTestId("branches-compare-rebase-button").click();
    await expect
      .element(page.getByTestId("branches-compare-rebase-result"))
      .toHaveTextContent(`Rebase finished: ${billingPending.length} migrations.`);
    expect(bodies.rebase).toHaveLength(1);
    const body = bodies.rebase![0]!;
    expect(body.target_series_id).toBe(MAIN);
    expect(body.target_migration_id).toBe(chosen!.id);
    expect(body.idempotency_key).toMatch(uuid());
  });

  it("a viewer sees no merge or rebase controls", async () => {
    await open("viewer");
    await expect.element(page.getByTestId("branches-compare-merge-button")).not.toBeInTheDocument();
    await expect
      .element(page.getByTestId("branches-compare-rebase-button"))
      .not.toBeInTheDocument();
    await expect.element(page.getByText("Merging and rebasing need an admin.")).toBeVisible();
  });

  it("no branches chosen shows the empty state", async () => {
    await open("admin", null, null);
    await expect.element(page.getByText("Choose two branches to compare")).toBeVisible();
  });
});
