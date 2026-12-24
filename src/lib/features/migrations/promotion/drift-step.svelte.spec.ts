import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { HttpResponse } from "msw";
import type { PromotionRunResponse } from "#lib/api/index.ts";
import {
  driftFinding,
  promotionDriftReport,
  promotionRun,
} from "#lib/testing/api/fixtures/migrations.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import Fixture from "./promotion-run.fixture.svelte";

vi.mock("$app/state", async () => ({
  page: (await import("#lib/testing/nav.svelte.ts")).nav.page,
}));
vi.mock("$app/navigation", async () => ({
  replaceState: (await import("#lib/testing/nav.svelte.ts")).nav.replaceState,
}));

// Phase 6 task 68 (D27): the drift check sends the chosen target schema, a hard block stops
// the wizard, and the bundle shows its checksum and expiry.

const WS = workspaces.owner.id;
type Body = Record<string, unknown>;
let bodies: Body[] = [];
let changed = 0;

beforeEach(async () => {
  bodies = [];
  changed = 0;
  nav.reset("/");
  worker.use(
    sessionFresh(),
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, () => ({
      schemas: ["public", "audit"],
    })),
    handle(
      op.checkPromotionDriftApiV1MigrationsPromotionRunsPromotionRunIdDriftCheckPost,
      async (info) => {
        bodies.push((await info.request.json()) as Body);
        return promotionRun({
          status: "ready",
          drift_report: promotionDriftReport(),
          bundle_export_id: "b1000000-0000-4000-8000-000000000001",
        });
      }
    ),
    handle(op.getPromotionBundleApiV1MigrationsPromotionRunsPromotionRunIdBundleGet, () =>
      // The wizard shows only the checksum and expiry, not the bundle's contents.
      HttpResponse.json(
        {
          bundle_checksum: "sha256:abcdef00",
          expires_at: "2026-12-13T12:00:00.000Z",
          export_id: "b1000000-0000-4000-8000-000000000001",
        },
        { status: 200 }
      )
    )
  );
  await page.viewport(1440, 900);
});

const show = (run: PromotionRunResponse, role: "admin" | "viewer" = "admin") =>
  render(Fixture, {
    workspaceId: WS,
    run,
    onChanged: async () => {
      changed += 1;
    },
    role,
  });

const chooseSchema = async (name: string) => {
  await page.getByTestId("promotion-drift-schema").click();
  await page.getByRole("option", { name, exact: true }).click();
};

describe("the drift step (task 68)", () => {
  it("sends the chosen target schema to the drift check", async () => {
    await show(promotionRun({ status: "draft" }));
    await chooseSchema("audit");
    await page.getByTestId("promotion-drift-run").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toEqual({ target_schema: "audit" });
    // The body's capture runs in the handler, ahead of the mutation's `onSuccess`; poll for
    // the `replaceState` it performs instead of asserting it in the same tick.
    await expect.poll(() => nav.page.url.searchParams.get("schema")).toBe("audit");
    await expect.poll(() => changed).toBe(1);
  });

  it("a hard block stops the wizard here", async () => {
    const screen = await show(
      promotionRun({
        status: "blocked",
        drift_report: promotionDriftReport({
          status: "hard_block",
          findings: [driftFinding({ severity: "hard_block", code: "PRIMARY_KEY_DRIFT" })],
        }),
      })
    );
    await expect
      .element(page.getByTestId("promotion-drift-blocked"))
      .toHaveTextContent("blocked by drift");
    await expect
      .element(page.getByTestId("promotion-drift-report"))
      .toHaveTextContent("Hard block");
    await expect
      .element(page.getByTestId("promotion-drift-finding"))
      .toHaveTextContent("PRIMARY_KEY_DRIFT");
    // The wizard stays on the drift step: there is no import to run from here.
    expect(page.getByTestId("promotion-import-run").elements()).toHaveLength(0);
    await expectNoAxeViolations(screen.container);
  });

  it("a viewer sees no drift-check button (task 69 review, C12)", async () => {
    await show(promotionRun({ status: "draft" }), "viewer");
    expect(page.getByTestId("promotion-drift-run").elements()).toHaveLength(0);
  });

  it("shows the bundle checksum and expiry, formatted, never a raw ISO string", async () => {
    const screen = await show(
      promotionRun({
        status: "draft",
        drift_report: promotionDriftReport(),
        bundle_export_id: "b1000000-0000-4000-8000-000000000001",
      })
    );
    await expect.element(page.getByTestId("promotion-bundle")).toHaveTextContent("sha256:abcdef00");
    await expect.element(page.getByTestId("promotion-bundle")).toHaveTextContent("Dec 13, 2026");
    await expect
      .element(page.getByTestId("promotion-bundle"))
      .not.toHaveTextContent("2026-12-13T12:00:00.000Z");
    await expectNoAxeViolations(screen.container);
  });
});
