import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationEnvironmentResponse, PromotionRunResponse } from "#lib/api/index.ts";
import { promotionItem, promotionRun } from "#lib/testing/api/fixtures/migrations.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./promotion-run.fixture.svelte";

// Phase 6 task 68 (D27): import is enabled after `ready`, the run's environment is sent
// unchanged, a run without one chooses from the target's environments or none, and the two
// environment refusals are worded.

const WS = workspaces.owner.id;
const STAGING_ID = "e1000000-0000-4000-8000-000000000001";
const PRODUCTION_ID = "e1000000-0000-4000-8000-000000000002";
type Body = Record<string, unknown>;
let bodies: Body[] = [];
let changed = 0;
let importFailure: { status: number; code: string } | null = null;

beforeEach(async () => {
  bodies = [];
  changed = 0;
  importFailure = null;
  worker.use(
    sessionFresh(),
    handle(op.listPromotionEnvironmentsApiV1MigrationsEnvironmentsGet, () => {
      const items: MigrationEnvironmentResponse[] = [
        {
          id: STAGING_ID,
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
        {
          id: PRODUCTION_ID,
          workspace_id: WS,
          connection_id: promotionRun().target_connection_id,
          name: "Production",
          kind: "production",
          promotion_order: 2,
          requires_approval: true,
          requires_backup: true,
          created_by: null,
          created_at: "2026-06-28T12:00:00+00:00",
          updated_at: "2026-06-28T12:00:00+00:00",
        },
      ];
      return { items, total: 2 };
    }),
    handle(
      op.importPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdImportPost,
      async (info) => {
        bodies.push((await info.request.json()) as Body);
        if (importFailure) {
          return problem(importFailure.status, {
            code: importFailure.code as "PROMOTION_ENVIRONMENT_CONFLICT",
            error: importFailure.code,
          });
        }
        return promotionRun({
          status: "ready",
          items: [
            promotionItem({
              target_migration_id: "a0000000-0000-4000-8000-000000000002",
            }),
          ],
        });
      }
    )
  );
  await page.viewport(1440, 900);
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

const chooseEnvironment = async (name: string) => {
  await page.getByTestId("promotion-import-environment").click();
  await page.getByRole("option", { name, exact: true }).click();
};

describe("the import step (task 68)", () => {
  it("is enabled after ready, and sends the run's environment unchanged", async () => {
    const screen = await show(promotionRun({ status: "ready", items: [promotionItem()] }));
    await expect.element(page.getByTestId("promotion-import-run")).toBeEnabled();
    await expect.element(page.getByTestId("promotion-import")).toHaveTextContent("Staging");
    await page.getByTestId("promotion-import-run").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toEqual({
      target_environment_id: STAGING_ID,
      target_schema: "public",
    });
    // The body's capture runs in the handler, ahead of the mutation's `onSuccess`; poll for it.
    await expect.poll(() => changed).toBe(1);
    await expectNoAxeViolations(screen.container);
  });

  it("sends the chosen environment for a run without one", async () => {
    await show(
      promotionRun({ status: "ready", items: [promotionItem()], target_environment_id: null })
    );
    await chooseEnvironment("Production");
    await page.getByTestId("promotion-import-run").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toEqual({
      target_environment_id: PRODUCTION_ID,
      target_schema: "public",
    });
  });

  it("sends none when no environment is chosen, so every environment governs together", async () => {
    await show(
      promotionRun({ status: "ready", items: [promotionItem()], target_environment_id: null })
    );
    await chooseEnvironment("None — every environment of the target governs together");
    await page.getByTestId("promotion-import-run").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toEqual({ target_environment_id: null, target_schema: "public" });
  });

  it("a viewer sees no Import button (task 69 review, C12)", async () => {
    await show(promotionRun({ status: "ready", items: [promotionItem()] }), "viewer");
    expect(page.getByTestId("promotion-import-run").elements()).toHaveLength(0);
  });

  it("words PROMOTION_ENVIRONMENT_CONFLICT and PROMOTION_ENVIRONMENT_NOT_FOUND", async () => {
    const screen = await show(promotionRun({ status: "ready", items: [promotionItem()] }));
    importFailure = { status: 409, code: "PROMOTION_ENVIRONMENT_CONFLICT" };
    await page.getByTestId("promotion-import-run").click();
    await expect
      .element(page.getByTestId("promotion-import-error"))
      .toHaveTextContent("Import keeps the run's environment");
    importFailure = { status: 404, code: "PROMOTION_ENVIRONMENT_NOT_FOUND" };
    await page.getByTestId("promotion-import-run").click();
    await expect
      .element(page.getByTestId("promotion-import-error"))
      .toHaveTextContent("The environment was deleted");
    await expectNoAxeViolations(screen.container);
  });
});
