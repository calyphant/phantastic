import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationEnvironmentResponse } from "#lib/api/index.ts";
import { readOnlyConnection, readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./environments.fixture.svelte";

// Phase 6 task 64, D28: the environments list in the order returned, with the kind as a word
// and the two governance flags as words; admins create, rename and delete, viewers read.

const WS = workspaces.owner.id;
const CONNECTIONS = [
  { id: readWriteConnection.id, name: readWriteConnection.name },
  { id: readOnlyConnection.id, name: readOnlyConnection.name },
];

const staging: MigrationEnvironmentResponse = {
  id: "e1000000-0000-4000-8000-000000000001",
  workspace_id: WS,
  connection_id: readWriteConnection.id,
  name: "Staging",
  kind: "staging",
  promotion_order: 1,
  requires_approval: true,
  requires_backup: false,
  created_by: null,
  created_at: "2026-06-28T12:00:00+00:00",
  updated_at: "2026-06-28T12:00:00+00:00",
};
const production: MigrationEnvironmentResponse = {
  ...staging,
  id: "e1000000-0000-4000-8000-000000000002",
  connection_id: readOnlyConnection.id,
  name: "Production",
  kind: "production",
  promotion_order: 2,
  requires_approval: true,
  requires_backup: true,
};

type Body = Record<string, unknown>;
let bodies: Body[] = [];
let calls: string[] = [];

const captureBody = async (request: { json(): Promise<unknown> }): Promise<Body> =>
  (await request.json().catch(() => ({}))) as Body;

beforeEach(async () => {
  bodies = [];
  calls = [];
  worker.use(
    sessionFresh(),
    handle(op.createPromotionEnvironmentApiV1MigrationsEnvironmentsPost, async (info) => {
      bodies.push(await captureBody(info.request));
      calls.push("create");
      return {
        ...staging,
        id: "e1000000-0000-4000-8000-000000000003",
        name: bodies[0]!.name as string,
      };
    }),
    handle(
      op.updatePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdPatch,
      async (info) => {
        bodies.push(await captureBody(info.request));
        calls.push(`update:${info.params.environment_id}`);
        return { ...staging, ...(bodies.at(-1) as object) };
      }
    ),
    handle(op.deletePromotionEnvironmentApiV1MigrationsEnvironmentsEnvironmentIdDelete, (info) => {
      calls.push(`delete:${info.params.environment_id}`);
      return undefined as never;
    })
  );
  await page.viewport(1440, 900);
});

const open = (role: "owner" | "admin" | "editor" | "viewer" = "admin") =>
  render(Fixture, {
    workspaceId: WS,
    role,
    environments: { items: [staging, production], total: 2 },
    connections: CONNECTIONS,
  });

describe("the environments list (task 64)", () => {
  it("lists in the order returned, with kind and flags as words", async () => {
    const screen = await open();
    await expect.element(page.getByTestId("environments-list")).toBeVisible();
    // The order is the server's: Staging first, Production second, never re-sorted here.
    const rows = [...screen.container.querySelectorAll('[data-testid="environments-list"] li')].map(
      (row) => (row.textContent ?? "").replace(/\s+/g, " ")
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Staging");
    expect(rows[1]).toContain("Production");
    expect(rows[0]).toContain(`Staging · ${readWriteConnection.name}`);
    expect(rows[0]).toContain("Approval required · No backup required");
    expect(rows[1]).toContain("Approval required · Backup required");
    await expectNoAxeViolations(screen.container);
  });

  it("links each row to its scoped policy editor (task 65, D28)", async () => {
    const screen = await open();
    await expect.element(page.getByTestId("environments-list")).toBeVisible();
    const row = screen.container.querySelector(
      `[data-testid="environment-${staging.id}"]`
    ) as HTMLElement;
    const link = row.querySelector("a") as HTMLAnchorElement;
    expect(link.textContent).toContain("Policy");
    expect(link.getAttribute("href")).toBe(
      `/w/${workspaces.owner.id}/c/${readWriteConnection.id}/migrations/governance?environment_id=${staging.id}`
    );
  });

  it("creates an environment with the generated body", async () => {
    await open();
    await page.getByTestId("environments-add").click();
    await page.getByTestId("environment-name").fill("QA");
    await page.getByTestId("environment-kind").click();
    await page.getByRole("option", { name: "Staging" }).click();
    await page.getByTestId("environment-order").fill("3");
    await page.getByTestId("environment-save").click();
    await expect
      .element(page.getByTestId("environments-notice"))
      .toHaveTextContent("Environment added.");
    expect(calls).toEqual(["create"]);
    expect(bodies[0]).toEqual({
      connection_id: readWriteConnection.id,
      name: "QA",
      kind: "staging",
      promotion_order: 3,
      requires_approval: true,
      requires_backup: false,
    });
  });

  it("refuses a duplicate name on the name field", async () => {
    worker.use(
      handle(op.createPromotionEnvironmentApiV1MigrationsEnvironmentsPost, () =>
        problem(409, {
          code: "PROMOTION_ENVIRONMENT_CONFLICT",
          detail: {
            code: "PROMOTION_ENVIRONMENT_CONFLICT",
            message: "Promotion environment name already exists.",
          },
        })
      )
    );
    await open();
    await page.getByTestId("environments-add").click();
    await page.getByTestId("environment-name").fill("Staging");
    await page.getByTestId("environment-save").click();
    await expect
      .element(page.getByTestId("environment-name-error"))
      .toHaveTextContent("Promotion environment name already exists.");
  });

  it("renames through the editor, sending only the changed field", async () => {
    await open();
    await page.getByTestId(`environment-edit-${staging.id}`).click();
    await page.getByTestId("environment-name").fill("Staging 2");
    await page.getByTestId("environment-save").click();
    await expect
      .element(page.getByTestId("environments-notice"))
      .toHaveTextContent("Environment saved.");
    expect(calls).toEqual([`update:${staging.id}`]);
    expect(bodies[0]).toEqual({ name: "Staging 2" });
  });

  it("deletes only after the dialog says runs keep the id", async () => {
    await open();
    await page.getByTestId(`environment-delete-${staging.id}`).click();
    await expect
      .element(page.getByRole("dialog"))
      .toHaveTextContent("Promotion runs keep the id for audit only.");
    await page.getByTestId("environment-delete-confirm").click();
    await expect
      .element(page.getByTestId("environments-notice"))
      .toHaveTextContent("Environment deleted.");
    expect(calls).toEqual([`delete:${staging.id}`]);
  });

  it("shows a viewer no controls", async () => {
    const screen = await open("viewer");
    await expect.element(page.getByTestId("environments-list")).toBeVisible();
    expect(screen.container.querySelector('[data-testid="environments-add"]')).toBeNull();
    expect(
      screen.container.querySelector(`[data-testid="environment-edit-${staging.id}"]`)
    ).toBeNull();
    expect(
      screen.container.querySelector(`[data-testid="environment-delete-${staging.id}"]`)
    ).toBeNull();
  });
});
