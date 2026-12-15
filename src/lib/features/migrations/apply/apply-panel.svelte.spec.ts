import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationResponse } from "#lib/api/index.ts";
import type { RowContext } from "#lib/domain/migrations/actions.ts";
import { backupList, governedRow, migrationRow } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./apply-panel.fixture.svelte";

// Phase 6 tasks 28 to 30: the gates a governed row reports before the click and none for an
// ungoverned one; the backup step sending `auto_backup` once and a picked `backup_id` once; the
// force dialog absent before any refusal, held back by a blank reason, and never on the first
// request; and a confirmation token sent back once.

const WS = workspaces.owner.id;
const ctx: RowContext = {
  apply: { allowed: true },
  create: { allowed: true },
  revert: { allowed: true },
  lease: { applying: false },
  formatTime: (iso) => iso,
};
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
const queued = () =>
  json(202, { status: "applying", task_id: "task-1", migration_id: "m", message: "Queued" });

beforeEach(async () => {
  bodies = [];
  answers = [];
  worker.use(
    sessionFresh(),
    handle(
      op.applyMigrationApiV1MigrationsConnectionIdMigrationIdApplyPost,
      async ({ request }) => {
        bodies.push((await request.json()) as Body);
        return answers.shift() ?? queued();
      }
    ),
    handle(op.listBackupsApiV1BackupsConnectionIdGet, () => structuredClone(backupList))
  );
  await page.viewport(900, 900);
});

const show = (row: MigrationResponse) =>
  render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID, row, ctx });

describe("apply panel", () => {
  it("lists every gate a governed row reports before the click", async () => {
    const screen = await show(governedRow());
    const gates = page.getByTestId("apply-gates");
    await expect.element(gates).toBeVisible();
    await expect.element(gates.getByText(/approval/i)).toBeVisible();
    await expect.element(gates.getByText(/backup/i)).toBeVisible();
    // The approval is pending, so Apply stays disabled until reviewers answer.
    await expect.element(page.getByTestId("apply-send")).toBeDisabled();
    await expectNoAxeViolations(screen.container);
  });

  it("shows no gate for an ungoverned row, and queues on 202", async () => {
    await show(migrationRow(7));
    expect(page.getByTestId("apply-gates").elements()).toHaveLength(0);
    await page.getByTestId("apply-send").click();
    await expect.element(page.getByTestId("apply-queued")).toBeVisible();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ async_apply: true });
    expect(typeof bodies[0]?.idempotency_key).toBe("string");
  });

  it("sends auto_backup once, then a picked backup_id once, never both", async () => {
    answers = [blocked("BACKUP_REQUIRED"), blocked("BACKUP_TOO_OLD"), queued()];
    await show(migrationRow(8));
    await page.getByTestId("apply-send").click();
    await expect.element(page.getByTestId("backup-step")).toBeVisible();
    // Newest first, completed only.
    const list = page.getByTestId("backup-list");
    await expect.element(list.getByText("Before release 41")).toBeVisible();
    expect(list.getByRole("radio").elements()).toHaveLength(2);
    await list.getByRole("radio").first().click();
    await page.getByTestId("backup-use").click();
    await expect.element(page.getByText("That backup is too old")).toBeVisible();
    await page.getByTestId("backup-auto").click();
    await expect.element(page.getByTestId("apply-queued")).toBeVisible();
    expect(bodies.map((b) => [b.auto_backup, b.backup_id])).toEqual([
      [undefined, undefined],
      [undefined, backupList.backups[0]?.id],
      [true, undefined],
    ]);
    expect(new Set(bodies.map((b) => b.idempotency_key)).size).toBe(1);
  });

  it("offers force only after a refusal, holds it for a blank reason, then sends it", async () => {
    answers = [blocked("OUTSIDE_APPLY_WINDOW"), queued()];
    const row = migrationRow(9, {
      force_apply_allowed: true,
      force_apply_requirements: {
        allowed_roles: ["owner", "admin"],
        backup_id_required: false,
        backup_required: false,
        confirmation_required: false,
        emergency_force_apply_allowed: false,
        reason_required: true,
        role_allowed: true,
      },
    });
    await show(row);
    expect(page.getByTestId("force-open").elements()).toHaveLength(0);
    await page.getByTestId("apply-send").click();
    await expect.element(page.getByTestId("apply-blocked")).toBeVisible();
    await page.getByTestId("force-open").click();
    const dialog = page.getByRole("alertdialog");
    const confirm = dialog.getByRole("button", { name: "Force apply" });
    await page.getByTestId("force-reason").fill("   ");
    await expect.element(confirm).toBeDisabled();
    await page.getByTestId("force-reason").fill("  Hotfix for INC-42 ");
    await confirm.click();
    await expect.element(page.getByTestId("apply-queued")).toBeVisible();
    expect(bodies[0]?.force_apply).toBeUndefined();
    expect(bodies[1]).toMatchObject({ force_apply: true, force_reason: "Hotfix for INC-42" });
  });

  it("confirms a challenge with its token once, keeping the key", async () => {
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
      queued(),
    ];
    await show(migrationRow(10, { risk_level: "destructive", up_sql: "DROP TABLE public.x;" }));
    await page.getByTestId("apply-send").click();
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Apply" }).click();
    await expect.element(page.getByTestId("apply-queued")).toBeVisible();
    expect(bodies[0]?.confirmed).toBeUndefined();
    expect(bodies[1]).toMatchObject({ confirmed: true, confirm_token: "tok-9" });
    expect(bodies[1]?.idempotency_key).toBe(bodies[0]?.idempotency_key);
  });
});
