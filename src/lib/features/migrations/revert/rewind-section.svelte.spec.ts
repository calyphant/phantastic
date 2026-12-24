import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationResponse } from "#lib/api/index.ts";
import {
  backupList,
  migrationRow,
  rewindPlan,
  rollbackSimulation,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./rewind-section.fixture.svelte";

// Phase 6 task 74 (D29): rewind plans, then simulates, then applies the forward-only
// compensating migration. The plan's SQL and risk are shown, and its reversibility is worded.
// When the plan requires a snapshot, no apply goes out without a backup choice: the backup step
// comes first and its choice sends the apply. A destructive rewind confirms with its token once;
// the new rewind migration reaches the caller and the timeline reloads.

const WS = workspaces.owner.id;
type Body = Record<string, unknown>;
let bodies: Body[] = [];
let answers: Response[] = [];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const blocked = (code: string, extra: Body = {}) =>
  json(409, {
    code,
    error: code,
    detail: {
      status: "blocked",
      code,
      message: `Blocked: ${code}`,
      pending_predecessor_count: 0,
      sql: [],
      conflicts: [],
      next_actions: [],
      warnings: [],
      ...extra,
    },
  });

const target = migrationRow(198);
const rewindRow = migrationRow(201, {
  label: "Rewind to 20261101000198",
  execution_status: "applied",
  status: "applied",
  status_label: "Applied",
  derived_status: "applied",
  applied: true,
});
let planOverrides: Partial<ReturnType<typeof rewindPlan>> = {};

beforeEach(async () => {
  bodies = [];
  answers = [];
  planOverrides = {};
  worker.use(
    sessionFresh(),
    handle(op.planCompensatingRewindApiV1MigrationsConnectionIdRewindPlanPost, () =>
      structuredClone(rewindPlan(planOverrides))
    ),
    handle(op.simulateRewindPlanApiV1MigrationsConnectionIdRewindPlanSimulatePost, () =>
      structuredClone(rollbackSimulation())
    ),
    handle(
      op.applyCompensatingRewindApiV1MigrationsConnectionIdRewindApplyPost,
      async ({ request }) => {
        bodies.push((await request.json()) as Body);
        return answers.shift() ?? json(200, [structuredClone(rewindRow)]);
      }
    ),
    handle(op.listBackupsApiV1BackupsConnectionIdGet, () => structuredClone(backupList))
  );
  await page.viewport(900, 900);
});

const show = (applied: MigrationResponse[][] = [], reloads: number[] = []) =>
  render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID, row: target, applied, reloads });

async function planned(): Promise<void> {
  await page.getByTestId("revert-rewind-plan").click();
  await expect.element(page.getByTestId("revert-plan")).toBeVisible();
}

async function simulated(): Promise<void> {
  await planned();
  await page.getByTestId("revert-rewind-simulate").click();
  await expect.element(page.getByTestId("revert-simulation")).toBeVisible();
}

describe("rewind section", () => {
  it("plans with SQL, risk and reversibility, then simulates", async () => {
    const screen = await show();
    expect(page.getByTestId("revert-rewind-simulate").elements()).toHaveLength(0);
    await planned();
    const plan = page.getByTestId("revert-plan");
    await expect.element(plan.getByTestId("revert-plan-hops")).toHaveTextContent("2");
    await expect
      .element(plan.getByTestId("revert-plan-reversibility"))
      .toHaveTextContent("Needs a snapshot to undo");
    await expect.element(plan).toHaveTextContent("Destructive");
    await expect.element(plan).toHaveTextContent("DROP COLUMN note_200");
    await page.getByTestId("revert-rewind-simulate").click();
    await expect.element(page.getByTestId("revert-simulation")).toBeVisible();
    await expect.element(page.getByTestId("revert-rewind-reason")).toBeVisible();
    await expectNoAxeViolations(screen.container);
  });

  it("sends nothing without a backup choice when a snapshot is required", async () => {
    await show();
    await simulated();
    // No Apply button while the plan requires a snapshot: only the backup step can send.
    expect(page.getByTestId("revert-rewind-run").elements()).toHaveLength(0);
    await expect.element(page.getByTestId("backup-step")).toBeVisible();
    await page.getByTestId("revert-rewind-reason").fill("nine char");
    await expect.element(page.getByTestId("backup-auto")).toBeDisabled();
    await page.getByTestId("revert-rewind-reason").fill("ten chars!");
    await expect.element(page.getByTestId("backup-auto")).toBeEnabled();
    expect(bodies).toHaveLength(0);
  });

  it("backs up, confirms a destructive rewind with its token once, and reloads", async () => {
    answers = [
      blocked("CONFIRMATION_REQUIRED", {
        warnings: [
          {
            code: "CONFIRMATION_CHALLENGE",
            message: "Confirm",
            confirm_token: "tok-9",
            expires_in_seconds: 120,
          },
        ],
      }),
      json(200, [structuredClone(rewindRow)]),
    ];
    const applied: MigrationResponse[][] = [];
    const reloads: number[] = [];
    await show(applied, reloads);
    await simulated();
    await page.getByTestId("revert-rewind-reason").fill("Hotfix for INC-42");
    await page.getByTestId("backup-auto").click();
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog).toHaveTextContent("Apply this rewind?");
    await dialog.getByRole("button", { name: "Apply rewind" }).click();
    await expect
      .element(page.getByTestId("revert-done"))
      .toHaveTextContent("Rewind to 20261101000198 applied");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({ auto_backup: true, reason: "Hotfix for INC-42" });
    expect(bodies[0]?.confirmed).toBeUndefined();
    expect(bodies[1]).toMatchObject({ confirmed: true, confirm_token: "tok-9" });
    expect(bodies[1]?.idempotency_key).toBe(bodies[0]?.idempotency_key);
    expect(applied).toHaveLength(1);
    expect(applied[0]?.map((row) => row.id)).toEqual([rewindRow.id]);
    expect(reloads).toHaveLength(1);
  });

  it("applies directly when no snapshot is required", async () => {
    planOverrides = { requires_snapshot: false, reversibility: "reversible" };
    await show();
    await simulated();
    await expect.element(page.getByTestId("backup-step")).not.toBeInTheDocument();
    await page.getByTestId("revert-rewind-reason").fill("Hotfix for INC-42");
    await page.getByTestId("revert-rewind-run").click();
    await expect.element(page.getByTestId("revert-done")).toBeVisible();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ reason: "Hotfix for INC-42" });
  });
});
