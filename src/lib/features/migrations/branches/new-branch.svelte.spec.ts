import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import {
  SERIES,
  migrationId,
  seriesById,
  seriesTree,
  ungovernedPolicy,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./new-branch.fixture.svelte";

// Phase 6 task 60: the new-branch dialog sends the generated body — name, description, fork
// point defaulting to the active head, Copy pending changes, Make active now — and a duplicate
// name is refused on the name field with `SERIES_NAME_NOT_UNIQUE`.

const WS = workspaces.owner.id;
type Body = Record<string, unknown>;
let bodies: Body[] = [];
let createCalls = 0;
const uuid = () => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const captureBody = async (request: { json(): Promise<unknown> }): Promise<Body> =>
  (await request.json().catch(() => ({}))) as Body;

beforeEach(async () => {
  bodies = [];
  createCalls = 0;
  worker.use(
    sessionFresh(),
    handle(op.createMigrationSeriesApiV1MigrationsConnectionIdSeriesPost, async (info) => {
      bodies.push(await captureBody(info.request));
      createCalls += 1;
      return {
        ...structuredClone(seriesById(SERIES.billing.id)),
        id: "9e000000-0000-4000-8000-000000000001",
        name: bodies[0]!.name as string,
      };
    })
  );
  await page.viewport(1440, 900);
});

const open = (role: "owner" | "admin" | "editor" | "viewer" = "editor") =>
  render(Fixture, {
    workspaceId: WS,
    connectionId: CONNECTION_ID,
    tree: seriesTree,
    role,
    policy: ungovernedPolicy,
  });

describe("the new branch dialog (task 60)", () => {
  it("sends the generated body, forked from the active head", async () => {
    const screen = await open();
    await page.getByTestId("branches-new").click();
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByTestId("new-branch-fork")).toHaveTextContent("Queued change 7");
    await page.getByTestId("new-branch-name").fill("spike-otel");
    await page.getByTestId("new-branch-description").fill("Spike the OTel exporter");
    await page.getByTestId("new-branch-copy").click();
    await page.getByTestId("new-branch-activate").click();
    await page.getByTestId("new-branch-create").click();
    await expect
      .element(page.getByTestId("new-branch-created"))
      .toHaveTextContent("9e000000-0000-4000-8000-000000000001");
    expect(createCalls).toBe(1);
    expect(bodies).toHaveLength(1);
    const body = bodies[0]!;
    expect(body.name).toBe("spike-otel");
    expect(body.description).toBe("Spike the OTel exporter");
    expect(body.base_migration_id).toBe(migrationId(230));
    expect(body.copy_pending_changes).toBe(true);
    expect(body.activate).toBe(true);
    expect(body.idempotency_key).toMatch(uuid());
    await expectNoAxeViolations(screen.container);
  });

  it("shows the server's message on the name when it is not unique", async () => {
    worker.use(
      handle(op.createMigrationSeriesApiV1MigrationsConnectionIdSeriesPost, () =>
        problem(409, {
          code: "SERIES_NAME_NOT_UNIQUE",
          detail: {
            code: "SERIES_NAME_NOT_UNIQUE",
            message: "A branch named billing-v2 already exists.",
          },
        })
      )
    );
    await open();
    await page.getByTestId("branches-new").click();
    await page.getByTestId("new-branch-name").fill("billing-v2");
    await page.getByTestId("new-branch-create").click();
    await expect
      .element(page.getByTestId("new-branch-name-error"))
      .toHaveTextContent("A branch named billing-v2 already exists.");
  });

  it("refuses an empty name without a request", async () => {
    await open();
    await page.getByTestId("branches-new").click();
    await page.getByTestId("new-branch-create").click();
    await expect
      .element(page.getByTestId("new-branch-name-error"))
      .toHaveTextContent("Name must be 1 to 120 characters.");
    expect(createCalls).toBe(0);
  });

  it("hides the trigger from a viewer", async () => {
    await open("viewer");
    await expect.element(page.getByTestId("branches-new")).not.toBeInTheDocument();
  });
});
