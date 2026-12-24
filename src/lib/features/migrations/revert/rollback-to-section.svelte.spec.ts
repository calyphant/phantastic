import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationResponse } from "#lib/api/index.ts";
import {
  backupList,
  migrationRow,
  rollbackSimulation,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./rollback-to-section.fixture.svelte";

// Phase 6 task 73 (D29): rollback-to simulates first — hops, dropped and restored objects, the
// data-loss estimate, projection complete — then confirms with a reason. A policy that keeps
// history forward-only answers `ROLLBACK_TO_NOT_ALLOWED`, and a chain with a migration that has
// no down SQL answers `IRREVERSIBLE_CHAIN_MIGRATION`: both show the server's words. The
// answer's list reaches the caller that patches each row.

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
const refused = (code: string, message: string) =>
  json(409, { code, error: message, detail: { code, message } });

const target = migrationRow(198);
const rolledBack = [
  { ...migrationRow(200), applied: false, rolled_back_at: "2026-12-13T05:00:00.000Z" },
  { ...migrationRow(199), applied: false, rolled_back_at: "2026-12-13T05:00:00.000Z" },
];

beforeEach(async () => {
  bodies = [];
  answers = [];
  worker.use(
    sessionFresh(),
    handle(
      op.simulateRollbackToApiV1MigrationsConnectionIdRollbackToTargetMigrationIdSimulatePost,
      () => structuredClone(rollbackSimulation())
    ),
    handle(
      op.rollbackToMigrationApiV1MigrationsConnectionIdRollbackToTargetMigrationIdPost,
      async ({ request }) => {
        bodies.push((await request.json()) as Body);
        return answers.shift() ?? json(200, structuredClone(rolledBack));
      }
    ),
    handle(op.listBackupsApiV1BackupsConnectionIdGet, () => structuredClone(backupList))
  );
  await page.viewport(900, 900);
});

const show = (applied: MigrationResponse[][] = []) =>
  render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID, row: target, applied });

async function simulated(): Promise<void> {
  await page.getByTestId("revert-rollback-to-simulate").click();
  await expect.element(page.getByTestId("revert-simulation")).toBeVisible();
}

describe("rollback-to section", () => {
  it("simulates first, with Unknown rows at risk, then runs on a ten-character reason", async () => {
    const screen = await show();
    expect(page.getByTestId("revert-rollback-to-run").elements()).toHaveLength(0);
    await simulated();
    const simulation = page.getByTestId("revert-simulation");
    await expect.element(simulation.getByTestId("revert-simulation-hops")).toHaveTextContent("2");
    await expect.element(simulation).toHaveTextContent("public.orders.note_200");
    await expect.element(simulation).toHaveTextContent("Unknown");
    await expect.element(simulation).toHaveTextContent("Projection complete");
    await page.getByTestId("revert-rollback-to-reason").fill("nine char");
    await expect.element(page.getByTestId("revert-rollback-to-run")).toBeDisabled();
    await page.getByTestId("revert-rollback-to-reason").fill("ten chars!");
    await expect.element(page.getByTestId("revert-rollback-to-run")).toBeEnabled();
    await expectNoAxeViolations(screen.container);
  });

  it("confirms with its token once and hands the answer's list to the caller", async () => {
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
      json(200, structuredClone(rolledBack)),
    ];
    const applied: MigrationResponse[][] = [];
    await show(applied);
    await simulated();
    await page.getByTestId("revert-rollback-to-reason").fill("Hotfix for INC-42");
    await page.getByTestId("revert-rollback-to-run").click();
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog).toHaveTextContent("Roll back to 20261101000198?");
    await dialog.getByRole("button", { name: "Roll back to here" }).click();
    await expect
      .element(page.getByTestId("revert-done"))
      .toHaveTextContent("Rolled back to 20261101000198");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]?.confirmed).toBeUndefined();
    expect(bodies[1]).toMatchObject({ confirmed: true, confirm_token: "tok-9" });
    expect(bodies[1]?.idempotency_key).toBe(bodies[0]?.idempotency_key);
    expect(applied).toHaveLength(1);
    expect(applied[0]?.map((row) => row.id)).toEqual([rolledBack[0]?.id, rolledBack[1]?.id]);
  });

  it("words ROLLBACK_TO_NOT_ALLOWED in the server's words", async () => {
    answers = [
      refused("ROLLBACK_TO_NOT_ALLOWED", "Rollback to is not allowed by your governance policy"),
    ];
    await show();
    await simulated();
    await page.getByTestId("revert-rollback-to-reason").fill("Hotfix for INC-42");
    await page.getByTestId("revert-rollback-to-run").click();
    const alert = page.getByTestId("revert-refused");
    await expect.element(alert).toBeVisible();
    await expect
      .element(alert)
      .toHaveTextContent("Rollback to is not allowed by your governance policy");
    expect(bodies).toHaveLength(1);
  });

  it("words IRREVERSIBLE_CHAIN_MIGRATION in the server's words", async () => {
    answers = [
      refused(
        "IRREVERSIBLE_CHAIN_MIGRATION",
        "Migration 20261101000199 has no down SQL and cannot be rolled back"
      ),
    ];
    await show();
    await simulated();
    await page.getByTestId("revert-rollback-to-reason").fill("Hotfix for INC-42");
    await page.getByTestId("revert-rollback-to-run").click();
    const alert = page.getByTestId("revert-refused");
    await expect.element(alert).toBeVisible();
    await expect
      .element(alert)
      .toHaveTextContent("Migration 20261101000199 has no down SQL and cannot be rolled back");
  });
});
