import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { PromotionRunResponse } from "#lib/api/index.ts";
import {
  driftFinding,
  promotionDriftReport,
  promotionItem,
  promotionRun,
} from "#lib/testing/api/fixtures/migrations.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./promotion-run.fixture.svelte";

// Phase 6 task 69 (D27, D11): the apply step sends the drift report's epoch and checksum
// through the apply flow, asks once for the run's confirmation, and a stale drift sends the
// wizard back to the drift check instead of retrying here.

const WS = workspaces.owner.id;
const TARGET_ID = "a0000000-0000-4000-8000-000000000002";
type Body = Record<string, unknown>;
let bodies: Body[] = [];
let changed = 0;
/** The answers the apply handler gives, in order. */
let answers: unknown[] = [];

beforeEach(async () => {
  bodies = [];
  changed = 0;
  answers = [];
  worker.use(
    sessionFresh(),
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, () => ({
      schemas: ["public", "audit"],
    })),
    handle(
      op.applyPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdApplyPost,
      async (info) => {
        bodies.push((await info.request.json()) as Body);
        const next = answers.shift();
        if (next instanceof Response) return next;
        return next as PromotionRunResponse;
      }
    )
  );
  await page.viewport(1440, 900);
});

const readyRun = (): PromotionRunResponse =>
  promotionRun({
    status: "ready",
    drift_report: promotionDriftReport(),
    items: [promotionItem({ target_migration_id: TARGET_ID })],
  });

const show = (run: PromotionRunResponse, role: "admin" | "viewer" = "admin") =>
  render(Fixture, {
    workspaceId: WS,
    run,
    targetSchema: "public",
    role,
    onChanged: async () => {
      changed += 1;
    },
  });

describe("the apply step (task 69)", () => {
  it("sends the drift report's epoch and checksum and the target schema", async () => {
    answers = [
      promotionRun({
        status: "applying",
        drift_report: promotionDriftReport(),
        items: [promotionItem({ status: "applying", target_migration_id: TARGET_ID })],
      }),
    ];
    const screen = await show(readyRun());
    await page.getByTestId("promotion-apply-run").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toMatchObject({
      async_apply: true,
      target_schema: "public",
      current_target_schema_epoch: 7,
      current_target_schema_checksum: "sha256:22222222",
    });
    expect(bodies[0].idempotency_key).toEqual(expect.any(String));
    // The body's capture runs in the handler, ahead of the flow's `onSettled`; poll for it.
    await expect.poll(() => changed).toBe(1);
    await expectNoAxeViolations(screen.container);
  });

  it("a viewer sees no Apply button (task 69 review, C12)", async () => {
    await show(readyRun(), "viewer");
    expect(page.getByTestId("promotion-apply-run").elements()).toHaveLength(0);
  });

  it("asks once for the run's confirmation, then resends with the token", async () => {
    answers = [
      problem(409, {
        code: "PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED",
        error: "The target asks for confirmation.",
        detail: {
          warnings: [
            {
              code: "CONFIRMATION_CHALLENGE",
              confirm_token: "tok-promotion",
              expires_in_seconds: 300,
            },
          ],
        },
      }),
      promotionRun({
        status: "applying",
        drift_report: promotionDriftReport(),
        items: [promotionItem({ status: "applying", target_migration_id: TARGET_ID })],
      }),
    ];
    const screen = await show(readyRun());
    await page.getByTestId("promotion-apply-run").click();
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByText("The target asks for confirmation.")).toBeVisible();
    // The token is carried, never shown.
    expect(document.body.textContent).not.toContain("tok-promotion");
    await expectNoAxeViolations(screen.container);
    await dialog.getByRole("button", { name: "Apply", exact: true }).click();
    await expect.poll(() => bodies.length).toBe(2);
    expect(bodies[1]).toMatchObject({
      confirmed: true,
      confirm_token: "tok-promotion",
    });
    expect(bodies[1].idempotency_key).toBe(bodies[0].idempotency_key);
    await expect.poll(() => changed).toBe(1);
  });

  // A stale drift with the run blocked (2026-12-13, backend question 91): the refusal
  // re-reads the run once, and the re-read run — blocked — moves the wizard to the drift
  // check, where the re-check offer lives.
  it("a stale drift with a blocked run returns to the drift check", async () => {
    answers = [
      problem(409, {
        code: "PROMOTION_DRIFT_STALE",
        error: "Target schema changed since last drift-check.",
      }),
    ];
    const screen = await show(
      promotionRun({
        status: "ready",
        drift_report: promotionDriftReport({ status: "clean", findings: [] }),
        items: [promotionItem({ target_migration_id: TARGET_ID })],
      })
    );
    await page.getByTestId("promotion-apply-run").click();
    await expect
      .element(page.getByTestId("promotion-apply-drift-stale"))
      .toHaveTextContent("Target schema changed since last drift-check.");
    await expectNoAxeViolations(screen.container);
    // The refusal re-read the run once; the re-read run is blocked.
    await expect.poll(() => changed).toBe(1);
    await screen.rerender({
      workspaceId: WS,
      run: promotionRun({
        status: "blocked",
        drift_report: promotionDriftReport({
          status: "hard_block",
          findings: [
            driftFinding({
              severity: "hard_block",
              hard_block_reason: "Table orders_extra exists only on the target.",
            }),
          ],
        }),
        items: [promotionItem({ target_migration_id: TARGET_ID })],
      }),
      targetSchema: "public",
      onChanged: async () => {
        changed += 1;
      },
    });
    await expect.element(page.getByTestId("promotion-drift-run")).toBeVisible();
    expect(page.getByTestId("promotion-apply-run").elements()).toHaveLength(0);
  });

  // A stale drift with the run still ready and a warning report: no re-check — a force
  // approval, sent with the reason.
  it("a stale drift with a warning report offers a force approval", async () => {
    answers = [
      problem(409, {
        code: "PROMOTION_DRIFT_STALE",
        error: "Target schema changed since last drift-check.",
      }),
      promotionRun({
        status: "applying",
        drift_report: promotionDriftReport(),
        items: [promotionItem({ status: "applying", target_migration_id: TARGET_ID })],
      }),
    ];
    const screen = await show(readyRun());
    await page.getByTestId("promotion-apply-run").click();
    await expect
      .element(page.getByTestId("promotion-apply-drift-warning"))
      .toHaveTextContent("The drift report has warnings");
    expect(page.getByTestId("promotion-apply-back-to-drift").elements()).toHaveLength(0);
    await expectNoAxeViolations(screen.container);
    await page.getByTestId("promotion-apply-force").click();
    const dialog = page.getByRole("alertdialog");
    await page.getByTestId("force-reason").fill("Hotfix for INC-42");
    await dialog.getByRole("button", { name: "Force apply" }).click();
    await expect.poll(() => bodies.length).toBe(2);
    expect(bodies[1]).toMatchObject({ force_apply: true, force_reason: "Hotfix for INC-42" });
    expect(bodies[1].idempotency_key).toBe(bodies[0].idempotency_key);
  });

  // A stale drift with the run still ready and a report that needs review: the findings are
  // shown, and neither a re-check nor a force is offered.
  it("a stale drift with a report that needs review shows the findings", async () => {
    answers = [
      problem(409, {
        code: "PROMOTION_DRIFT_STALE",
        error: "Target schema changed since last drift-check.",
      }),
    ];
    const screen = await show(
      promotionRun({
        status: "ready",
        drift_report: promotionDriftReport({
          status: "requires_review",
          findings: [
            driftFinding({
              severity: "requires_review",
              review_reason: "A reviewer must approve this target-only change.",
            }),
          ],
        }),
        items: [promotionItem({ target_migration_id: TARGET_ID })],
      })
    );
    await page.getByTestId("promotion-apply-run").click();
    await expect
      .element(page.getByTestId("promotion-apply-drift-review"))
      .toHaveTextContent("The drift report needs review");
    await expect
      .element(page.getByTestId("promotion-apply-review-findings"))
      .toHaveTextContent("A reviewer must approve this target-only change.");
    expect(page.getByTestId("promotion-apply-back-to-drift").elements()).toHaveLength(0);
    expect(page.getByTestId("promotion-apply-force").elements()).toHaveLength(0);
    await expectNoAxeViolations(screen.container);
  });

  it("shows item progress as the run moves", async () => {
    const screen = await show(
      promotionRun({
        status: "applying",
        drift_report: promotionDriftReport(),
        items: [promotionItem({ status: "applying", target_migration_id: TARGET_ID })],
      })
    );
    await expect.element(page.getByTestId("promotion-apply-item")).toHaveTextContent("Applying");
    await screen.rerender({
      workspaceId: WS,
      run: promotionRun({
        status: "applied",
        drift_report: promotionDriftReport(),
        items: [promotionItem({ status: "applied", target_migration_id: TARGET_ID })],
      }),
      targetSchema: "public",
      onChanged: async () => {
        changed += 1;
      },
    });
    await expect.element(page.getByTestId("promotion-step-outcome")).toHaveTextContent("Outcome");
    await expect.element(page.getByText("Promotion applied.")).toBeVisible();
    await expectNoAxeViolations(screen.container);
  });
});
