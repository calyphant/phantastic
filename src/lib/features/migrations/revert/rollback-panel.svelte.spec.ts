import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationResponse } from "#lib/api/index.ts";
import { backupList, migrationRow } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import type { FlowStep } from "#lib/features/migrations/apply/apply-flow.svelte.ts";
import Fixture from "./rollback-panel.fixture.svelte";

// Phase 6 task 72 (D29): a single rollback from a row. The reason is 10 to 2000 after trimming;
// the head-first violation names the head to roll back first; a baseline row is refused in the
// server's words; a destructive rollback confirms with its token once.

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
const applied = (row: MigrationResponse) =>
  json(200, { ...row, applied: false, rolled_back_at: "2026-12-13T04:30:00.000Z" });

beforeEach(async () => {
  bodies = [];
  answers = [];
  worker.use(
    sessionFresh(),
    handle(
      op.rollbackMigrationApiV1MigrationsConnectionIdMigrationIdRollbackPost,
      async ({ request }) => {
        bodies.push((await request.json()) as Body);
        return answers.shift() ?? applied(migrationRow(10));
      }
    ),
    handle(op.listBackupsApiV1BackupsConnectionIdGet, () => structuredClone(backupList))
  );
  await page.viewport(900, 900);
});

const show = (row: MigrationResponse, settled: FlowStep[] = []) =>
  render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID, row, settled });

async function reasoned(): Promise<void> {
  await page.getByTestId("rollback-reason").fill("Hotfix for INC-42");
  await page.getByTestId("rollback-run").click();
}

describe("rollback panel", () => {
  it("keeps Roll back disabled for a nine-character reason", async () => {
    const screen = await show(migrationRow(10, { risk_level: "destructive" }));
    await expect.element(page.getByTestId("rollback-panel")).toBeVisible();
    await page.getByTestId("rollback-reason").fill("nine char");
    await expect.element(page.getByTestId("rollback-run")).toBeDisabled();
    await page.getByTestId("rollback-reason").fill("ten chars!");
    await expect.element(page.getByTestId("rollback-run")).toBeEnabled();
    await expectNoAxeViolations(screen.container);
  });

  it("walks ROLLBACK_ORDER_VIOLATION to the head it names", async () => {
    answers = [
      blocked("ROLLBACK_ORDER_VIOLATION", {
        message: "A later migration is still applied.",
        next_actions: [
          {
            code: "rollback_head_first",
            label: "Roll back 20261101000203 first, then retry",
          },
        ],
      }),
    ];
    await show(migrationRow(10));
    await reasoned();
    const alert = page.getByTestId("revert-blocked");
    await expect.element(alert).toBeVisible();
    await expect.element(alert).toHaveTextContent("A later migration is still applied.");
    await expect.element(alert).toHaveTextContent("Roll back 20261101000203 first, then retry");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ reason: "Hotfix for INC-42" });
  });

  it("refuses a baseline row in the server's words", async () => {
    answers = [refused("BASELINE_ROLLBACK_FORBIDDEN", "Baseline migrations cannot be rolled back")];
    await show(migrationRow(10, { is_baseline: true }));
    await reasoned();
    const alert = page.getByTestId("revert-refused");
    await expect.element(alert).toBeVisible();
    await expect.element(alert).toHaveTextContent("Baseline migrations cannot be rolled back");
  });

  it("confirms a destructive rollback with its token once, then shows it done", async () => {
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
      applied(migrationRow(10)),
    ];
    const settled: FlowStep[] = [];
    await show(migrationRow(10, { risk_level: "destructive" }), settled);
    await reasoned();
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog).toHaveTextContent("Roll back 20261101000010?");
    await dialog.getByRole("button", { name: "Roll back" }).click();
    await expect
      .element(page.getByTestId("revert-done"))
      .toHaveTextContent("20261101000010 is rolled back");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]?.confirmed).toBeUndefined();
    expect(bodies[1]).toMatchObject({ confirmed: true, confirm_token: "tok-9" });
    expect(bodies[1]?.idempotency_key).toBe(bodies[0]?.idempotency_key);
    expect(settled.at(-1)?.kind).toBe("applied");
  });
});
