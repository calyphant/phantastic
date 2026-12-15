import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationResponse } from "#lib/api/index.ts";
import type { RowContext } from "#lib/domain/migrations/actions.ts";
import { migrationRow } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import type { FlowStep } from "./apply-flow.svelte.ts";
import Fixture from "./apply-all-panel.fixture.svelte";

// Phase 6 task 33: Apply all names the loaded pending rows and says the server may hold more; a
// chain refusal names the failing migrations from its conflicts; the batch backup refusal says to
// apply one by one; one token confirms the set, and a renewed token says the set changed (D11).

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
const challenge = (token: string) => ({
  code: "CONFIRMATION_CHALLENGE",
  message: "Confirm",
  confirm_token: token,
  expires_in_seconds: 120,
});
const queued = () =>
  json(202, { status: "applying", task_id: "task-all", count: 2, message: "Queued" });

beforeEach(async () => {
  bodies = [];
  answers = [];
  worker.use(
    sessionFresh(),
    handle(op.applyAllPendingApiV1MigrationsConnectionIdApplyAllPost, async ({ request }) => {
      bodies.push((await request.json()) as Body);
      return answers.shift() ?? queued();
    })
  );
  await page.viewport(900, 900);
});

const rows = () => [
  migrationRow(301, { execution_status: "pending", label: "Add note" }),
  migrationRow(302, {
    execution_status: "pending",
    label: "Drop legacy",
    risk_level: "destructive",
  }),
];
const show = (pending: MigrationResponse[], extra: Partial<{ hasMore: boolean }> = {}) => {
  const settled: { step: FlowStep; ids: string[] }[] = [];
  const screen = render(Fixture, {
    workspaceId: WS,
    connectionId: CONNECTION_ID,
    pending,
    ctx,
    settled,
    ...extra,
  });
  return { screen, settled };
};

describe("apply all panel", () => {
  it("names the loaded pending rows, says the server may hold more, and queues", async () => {
    const pending = rows();
    const { screen, settled } = show(pending, { hasMore: true });
    await expect.element(page.getByTestId("apply-all-count")).toHaveTextContent("2 pending");
    await expect.element(page.getByTestId("apply-all-more")).toBeVisible();
    await expect.element(page.getByText("Drop legacy")).toBeVisible();
    await expectNoAxeViolations(screen.container);
    await page.getByTestId("apply-all-send").click();
    await expect.element(page.getByTestId("apply-all-progress")).toHaveTextContent("0 of 2");
    expect(bodies).toEqual([{ async_apply: true, idempotency_key: expect.any(String) }]);
    expect(settled[0]?.ids).toEqual(pending.map((row) => row.id));
  });

  it("names the migrations a projected chain refusal is about", async () => {
    answers = [
      blocked("PROJECTED_CHAIN_VALIDATION_FAILED", {
        conflicts: [
          { pending_migration: { version: "20261101000302", label: "Drop legacy" } },
          { pending_migration: { version: "20261101000302", label: "Drop legacy" } },
        ],
      }),
    ];
    show(rows());
    await page.getByTestId("apply-all-send").click();
    const failing = page.getByTestId("chain-failing");
    await expect.element(failing).toHaveTextContent("20261101000302 Drop legacy");
    expect(failing.element().querySelectorAll("li")).toHaveLength(1);
  });

  it("says to apply one by one when each migration needs its own backup", async () => {
    answers = [blocked("BATCH_GOVERNANCE_INPUT_REQUIRED")];
    show(rows());
    await page.getByTestId("apply-all-send").click();
    await expect.element(page.getByTestId("batch-backup")).toBeVisible();
  });

  it("confirms the set with one token and says when a new token covers a changed set", async () => {
    answers = [
      blocked("CONFIRMATION_REQUIRED", { warnings: [challenge("tok-1")] }),
      blocked("CONFIRMATION_REQUIRED", { warnings: [challenge("tok-2")] }),
      queued(),
    ];
    show(rows());
    await page.getByTestId("apply-all-send").click();
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Apply all" }).click();
    await expect.element(dialog.getByText(/pending migrations changed/)).toBeVisible();
    await dialog.getByRole("button", { name: "Apply all" }).click();
    await expect.element(page.getByTestId("apply-queued")).toBeVisible();
    expect(bodies.map((body) => body.confirm_token)).toEqual([undefined, "tok-1", "tok-2"]);
    expect(new Set(bodies.map((body) => body.idempotency_key)).size).toBe(1);
  });

  it("holds Apply all while another apply holds the lease", async () => {
    render(Fixture, {
      workspaceId: WS,
      connectionId: CONNECTION_ID,
      pending: rows(),
      ctx: { ...ctx, lease: { applying: true } },
    });
    await expect.element(page.getByTestId("apply-all-send")).toBeDisabled();
    await expect.element(page.getByTestId("apply-gates")).toBeVisible();
  });
});
