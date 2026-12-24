import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationEnvironmentResponse, PromotionRunResponse } from "#lib/api/index.ts";
import {
  baselineRequiredConnection,
  readOnlyConnection,
  readWriteConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { SERIES, seriesById } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./promote-dialog.fixture.svelte";

// Phase 6 task 66 (D27): the promote dialog sends `target_connection_id` and
// `target_environment_id` from the chosen environment, and only `target_connection_id` for a
// connection with no environment; a strict subset of migrations is sent as `migration_ids`.

const WS = workspaces.owner.id;
const BILLING = seriesById(SERIES.billing.id);
type Body = Record<string, unknown>;
let bodies: Body[] = [];
let created: PromotionRunResponse[] = [];

const env = (overrides: Partial<MigrationEnvironmentResponse>): MigrationEnvironmentResponse => ({
  id: "e1000000-0000-4000-8000-000000000001",
  workspace_id: WS,
  connection_id: readOnlyConnection.id,
  name: "Staging",
  kind: "staging",
  promotion_order: 1,
  requires_approval: true,
  requires_backup: false,
  created_by: null,
  created_at: "2026-06-28T12:00:00+00:00",
  updated_at: "2026-06-28T12:00:00+00:00",
  ...overrides,
});

const run: PromotionRunResponse = {
  id: "9a000000-0000-4000-8000-000000000001",
  workspace_id: WS,
  source_connection_id: CONNECTION_ID,
  source_series_id: SERIES.billing.id,
  target_connection_id: readOnlyConnection.id,
  target_environment_id: "e1000000-0000-4000-8000-000000000001",
  status: "draft",
  bundle_checksum: "sha256:00000000",
  bundle_export_id: null,
  drift_report: null,
  items: [],
  created_at: "2026-12-13T00:00:00+00:00",
  updated_at: "2026-12-13T00:00:00+00:00",
};

beforeEach(async () => {
  bodies = [];
  created = [];
  worker.use(
    sessionFresh(),
    handle(op.listPromotionEnvironmentsApiV1MigrationsEnvironmentsGet, () => ({
      items: [
        env({}),
        // On the source connection: never a target, so the dialog must not offer it.
        env({
          id: "e1000000-0000-4000-8000-000000000002",
          connection_id: readWriteConnection.id,
          name: "Production",
          kind: "production",
          promotion_order: 2,
        }),
      ],
      total: 2,
    })),
    handle(op.listConnectionsApiV1ConnectionsGet, () => ({
      items: [readWriteConnection, readOnlyConnection, baselineRequiredConnection],
      total: 3,
      limit: 100,
      offset: 0,
    })),
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, () => ({
      schemas: ["public", "audit"],
    })),
    handle(
      op.createPromotionRunApiV1MigrationsSourceConnectionIdSeriesSeriesIdPromotionRunsPost,
      async (info) => {
        bodies.push((await info.request.json()) as Body);
        return structuredClone(run);
      }
    )
  );
  await page.viewport(1440, 900);
});

const show = () =>
  render(Fixture, {
    workspaceId: WS,
    connectionId: CONNECTION_ID,
    series: BILLING,
    onCreated: (createdRun: PromotionRunResponse) => created.push(createdRun),
  });

const open = async () => {
  const screen = await show();
  await page.getByTestId("branch-panel-promote").click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
  return screen;
};

const choose = async (name: string) => {
  await page.getByTestId("promote-target").click();
  await page.getByRole("option", { name, exact: true }).click();
};

describe("the promote dialog (task 66)", () => {
  it("sends both ids from the chosen environment, and the whole branch when all are checked", async () => {
    const screen = await open();
    await choose("Staging · Replica");
    await expect.element(page.getByTestId("promote-create")).toBeEnabled();
    await page.getByTestId("promote-create").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toEqual({
      target_connection_id: readOnlyConnection.id,
      target_environment_id: "e1000000-0000-4000-8000-000000000001",
      source_schema: "public",
    });
    expect(created).toEqual([run]);
    await expectNoAxeViolations(screen.container);
  });

  it("sends only the connection id for a connection with no environment", async () => {
    await open();
    await choose("Replica (No environment)");
    await page.getByTestId("promote-create").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toEqual({
      target_connection_id: readOnlyConnection.id,
      source_schema: "public",
    });
    expect(bodies[0]).not.toHaveProperty("target_environment_id");
  });

  it("sends only the chosen migrations when some are unchecked", async () => {
    await open();
    await choose("Staging · Replica");
    const first = BILLING.migrations![0]!;
    await page.getByTestId(`promote-migration-${first.id}`).click();
    await page.getByTestId("promote-create").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]?.migration_ids).toEqual(
      BILLING.migrations!.slice(1).map((migration) => migration.id)
    );
  });

  it("keeps the create button disabled with no target, and never offers the source", async () => {
    const screen = await open();
    await expect.element(page.getByTestId("promote-create")).toBeDisabled();
    await page.getByTestId("promote-target").click();
    expect(page.getByRole("option", { name: "Production · Production" }).elements()).toHaveLength(
      0
    );
    expect(
      page.getByRole("option", { name: "Production (No environment)" }).elements()
    ).toHaveLength(0);
    await expect.element(page.getByRole("option", { name: "Staging · Replica" })).toBeVisible();
    await expect
      .element(page.getByRole("option", { name: "Replica (No environment)" }))
      .toBeVisible();
    await expectNoAxeViolations(screen.container);
  });
});
