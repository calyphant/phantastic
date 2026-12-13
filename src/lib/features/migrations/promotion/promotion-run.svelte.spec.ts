import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationEnvironmentResponse, PromotionRunResponse } from "#lib/api/index.ts";
import {
  promotionDriftReport,
  promotionItem,
  promotionRun,
} from "#lib/testing/api/fixtures/migrations.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./promotion-run.fixture.svelte";

// Phase 6 task 67 (D27): the run page renders every status's step, and a reload — a fresh
// mount with the same run — keeps the step, because the step comes from the run, not memory.

const WS = workspaces.owner.id;

beforeEach(async () => {
  worker.use(
    sessionFresh(),
    // The drift step reads the target's schemas for its picker (task 68).
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, () => ({
      schemas: ["public", "audit"],
    })),
    // The import step reads the target's environments to name the run's (task 68).
    handle(op.listPromotionEnvironmentsApiV1MigrationsEnvironmentsGet, () => {
      const items: MigrationEnvironmentResponse[] = [
        {
          id: "e1000000-0000-4000-8000-000000000001",
          workspace_id: WS,
          connection_id: promotionRun().target_connection_id,
          name: "Staging",
          kind: "staging",
          promotion_order: 1,
          requires_approval: true,
          requires_backup: false,
          created_by: null,
          created_at: "2026-06-28T12:00:00+00:00",
          updated_at: "2026-06-28T12:00:00+00:00",
        },
      ];
      return { items, total: 1 };
    }),
    handle(op.cancelPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdCancelPost, () =>
      promotionRun({ status: "cancelled" })
    )
  );
  await page.viewport(1440, 900);
});

const show = (
  run: PromotionRunResponse,
  options: {
    targetSchema?: string | null;
    role?: "owner" | "admin" | "editor" | "viewer";
    onChanged?: () => Promise<unknown>;
  } = {}
) =>
  render(Fixture, {
    workspaceId: WS,
    run,
    targetSchema: options.targetSchema ?? null,
    role: options.role ?? "admin",
    onChanged: options.onChanged ?? (async () => {}),
  });

const currentStepIs = async (testId: string) => {
  await expect.element(page.getByTestId(testId)).toHaveAttribute("aria-current", "step");
};

describe("the promotion run wizard (task 67)", () => {
  it.each(["draft", "drift_checking", "blocked"] as const)(
    "shows the drift check for %s",
    async (status) => {
      await show(promotionRun({ status }));
      await currentStepIs("promotion-step-drift");
      await expect
        .element(page.getByTestId("promotion-step-body"))
        .toHaveTextContent("Drift check");
    }
  );

  it("shows the drift report as a badge with a formatted time, never a raw ISO string", async () => {
    const screen = await show(
      promotionRun({ status: "blocked", drift_report: promotionDriftReport() })
    );
    await expect.element(page.getByTestId("promotion-drift-report")).toHaveTextContent("Warning");
    await expect
      .element(page.getByTestId("promotion-drift-report"))
      .toHaveTextContent("1 findings");
    await expect
      .element(page.getByTestId("promotion-drift-report"))
      .toHaveTextContent("Dec 1, 2026");
    await expect
      .element(page.getByTestId("promotion-drift-report"))
      .not.toHaveTextContent("2026-12-01T00:00:00.000Z");
    await expectNoAxeViolations(screen.container);
  });

  it("shows Import for ready until an item carries a target migration", async () => {
    const screen = await show(promotionRun({ status: "ready", items: [promotionItem()] }));
    await currentStepIs("promotion-step-import");
    await expect.element(page.getByTestId("promotion-step-body")).toHaveTextContent("1 migrations");
    await screen.rerender({
      run: promotionRun({
        status: "ready",
        items: [promotionItem({ target_migration_id: "a0000000-0000-4000-8000-000000000002" })],
      }),
    });
    await currentStepIs("promotion-step-apply");
  });

  it("shows Apply while applying, with the item counts", async () => {
    const screen = await show(
      promotionRun({
        status: "applying",
        items: [
          promotionItem({ status: "applied", order_index: 0 }),
          promotionItem({ status: "applying", order_index: 1 }),
          promotionItem({ order_index: 2 }),
        ],
      })
    );
    await currentStepIs("promotion-step-apply");
    await expect.element(page.getByTestId("promotion-item-counts")).toHaveTextContent("Applied");
    await expect
      .element(page.getByTestId("promotion-step-body"))
      .toHaveTextContent("Applying the migrations.");
    await expectNoAxeViolations(screen.container);
  });

  it.each([
    "applied",
    "failed",
    "failed_partial",
    "cancelled",
    "cancelled_after_partial_failure",
    "abandoned",
  ] as const)("shows the outcome for %s", async (status) => {
    await show(promotionRun({ status, items: [promotionItem({ status: "applied" })] }));
    await currentStepIs("promotion-step-outcome");
  });

  it("keeps the step across a reload", async () => {
    const first = await show(promotionRun({ status: "draft" }));
    await currentStepIs("promotion-step-drift");
    // A reload is a fresh mount with the same run: the step comes from the run, not memory.
    first.unmount();
    const second = await show(promotionRun({ status: "draft" }));
    await currentStepIs("promotion-step-drift");
    second.unmount();
    await show(promotionRun({ status: "ready", items: [promotionItem()] }));
    await currentStepIs("promotion-step-import");
  });

  it("offers Cancel until terminal, and hides it once cancelled (task 69, D27)", async () => {
    let changed = 0;
    const screen = await show(
      promotionRun({
        status: "ready",
        items: [promotionItem({ target_migration_id: "a0000000-0000-4000-8000-000000000002" })],
      }),
      {
        onChanged: async () => {
          changed += 1;
        },
      }
    );
    await page.getByTestId("promotion-cancel").click();
    await expect.poll(() => changed).toBe(1);
    await screen.rerender({
      run: promotionRun({ status: "cancelled", items: [promotionItem()] }),
    });
    await currentStepIs("promotion-step-outcome");
    expect(page.getByTestId("promotion-cancel").elements()).toHaveLength(0);
    await expectNoAxeViolations(screen.container);
  });

  it("a viewer sees no Cancel (task 69, C7)", async () => {
    await show(promotionRun({ status: "ready", items: [promotionItem()] }), {
      role: "viewer",
    });
    expect(page.getByTestId("promotion-cancel").elements()).toHaveLength(0);
  });
});
