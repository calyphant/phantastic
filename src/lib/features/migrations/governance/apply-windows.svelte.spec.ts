import { beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { applyWindowList, applyWindows } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./apply-windows.fixture.svelte";

// Phase 6 tasks 51 and 52 (D21): the overnight window is drawn on two days, keyboard focus
// moves through the grid, the list is as returned with workspace-wide windows marked, and the
// editor sends each body — while equal times are refused without a request.

const WS = workspaces.owner.id;
const OVERNIGHT = applyWindows[0];
const WEEKDAY = applyWindows[1];
const WORKSPACE = applyWindows[2];
type Body = Record<string, unknown>;
let bodies: Body[] = [];
let deleted: Body[] = [];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(async () => {
  bodies = [];
  deleted = [];
  worker.use(
    sessionFresh(),
    handle(op.listMigrationApplyWindowsApiV1MigrationsConnectionIdApplyWindowsGet, () =>
      structuredClone(applyWindowList)
    ),
    handle(
      op.createMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsPost,
      async ({ request }) => {
        bodies.push((await request.json()) as Body);
        return json(201, { ...applyWindows[0], name: "Nightly" });
      }
    ),
    handle(
      op.updateMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdPatch,
      async ({ request }) => {
        bodies.push((await request.json()) as Body);
        return json(200, WEEKDAY);
      }
    ),
    handle(
      op.deleteMigrationApplyWindowApiV1MigrationsConnectionIdApplyWindowsWindowIdDelete,
      async ({ request }) => {
        deleted.push((await request.json()) as Body);
        return json(200, { deleted: true, id: WEEKDAY.id });
      }
    )
  );
  await page.viewport(1440, 900);
});

const show = () => render(Fixture, { workspaceId: WS, connectionId: CONNECTION_ID, role: "admin" });
const cell = (id: string, day: number, start: number) =>
  page.getByTestId(`window-cell-${id}-${day}-${start}`);

describe("apply windows", () => {
  it("draws an overnight window on two days, Sunday night into Monday", async () => {
    const screen = await show();
    // Monday 22:00 to midnight, then Tuesday 00:00 to 02:00; and the same across Sunday night.
    await expect.element(cell(OVERNIGHT.id, 0, 1320)).toBeVisible();
    await expect.element(cell(OVERNIGHT.id, 1, 0)).toBeVisible();
    await expect.element(cell(OVERNIGHT.id, 6, 1320)).toBeVisible();
    await expect.element(cell(OVERNIGHT.id, 0, 0)).toBeVisible();
    // The weekday window stays on its own days.
    await expect.element(cell(WEEKDAY.id, 0, 120)).toBeVisible();
    await expect.element(cell(WEEKDAY.id, 4, 120)).toBeVisible();
    await expect.element(cell(WEEKDAY.id, 5, 120)).not.toBeInTheDocument();
    await expectNoAxeViolations(screen.container);
  });

  it("moves keyboard focus through the grid in day order", async () => {
    await show();
    await expect.element(cell(OVERNIGHT.id, 0, 1320)).toBeVisible();
    cell(OVERNIGHT.id, 0, 1320).element().focus();
    await userEvent.keyboard("{Tab}");
    await expect.element(cell(OVERNIGHT.id, 1, 0)).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect.element(cell(OVERNIGHT.id, 6, 1320)).toHaveFocus();
  });

  it("lists the windows as returned, workspace-wide and inactive marked", async () => {
    await show();
    await expect
      .element(page.getByTestId(`window-row-${WORKSPACE.id}`))
      .toHaveTextContent("Workspace-wide");
    await expect
      .element(page.getByTestId(`window-row-${WORKSPACE.id}`))
      .toHaveTextContent("Inactive");
    await expect
      .element(page.getByTestId(`window-row-${WEEKDAY.id}`))
      .toHaveTextContent("Weekday mornings");
    await expect
      .element(page.getByTestId(`window-row-${WEEKDAY.id}`))
      .toHaveTextContent("02:00–06:00");
    // The overnight window governs Risky and Destructive, worded, never the wire values.
    await expect
      .element(page.getByTestId(`window-row-${OVERNIGHT.id}`))
      .toHaveTextContent("Risky, Destructive");
  });

  it("refuses equal times without a request, then creates a workspace window", async () => {
    await show();
    await page.getByTestId("window-new").click();
    // The risk checkboxes are worded, never the wire values.
    await expect
      .element(page.getByRole("checkbox", { name: "Security sensitive" }))
      .toBeVisible();
    await page.getByTestId("window-name").fill("Nightly");
    await page.getByTestId("window-start").fill("02:00");
    await page.getByTestId("window-end").fill("02:00");
    await expect.element(page.getByTestId("window-save")).toBeDisabled();
    await expect
      .element(page.getByTestId("window-problem"))
      .toHaveTextContent("Start and end times must be different.");
    expect(bodies).toHaveLength(0);
    await page.getByTestId("window-end").fill("06:00");
    await page.getByTestId("window-scope-workspace").click();
    await page.getByTestId("window-save").click();
    // A workspace scope asks for confirmation first.
    await expect
      .element(page.getByRole("alertdialog"))
      .toHaveTextContent("every connection in the workspace");
    await page.getByRole("button", { name: "Create window", exact: true }).last().click();
    await expect.element(page.getByTestId("window-saved")).toHaveTextContent("Window saved.");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.connection_scope).toBe("workspace");
    expect(bodies[0]?.start_time).toBe("02:00:00");
    expect(bodies[0]?.end_time).toBe("06:00:00");
  });

  it("updates a window and deletes it only after confirming", async () => {
    await show();
    await page.getByTestId(`window-edit-${WEEKDAY.id}`).click();
    await page.getByTestId("window-name").fill("Weekday mornings, later");
    await page.getByTestId("window-save").click();
    await expect.element(page.getByTestId("window-saved")).toHaveTextContent("Window saved.");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toHaveProperty("connection_scope");
    expect(bodies[0]?.name).toBe("Weekday mornings, later");
    await page.getByTestId("window-delete").click();
    await expect
      .element(page.getByRole("alertdialog"))
      .toHaveTextContent("Migrations will no longer be held to this window.");
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete this apply window?", exact: true })
      .click();
    await expect.element(page.getByTestId("window-editor")).not.toBeInTheDocument();
    expect(deleted).toHaveLength(1);
    expect(deleted[0]?.confirm_delete).toBe(true);
    expect(typeof deleted[0]?.idempotency_key).toBe("string");
  });
});
