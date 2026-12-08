import { beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { Access } from "#lib/domain/access/can.ts";
import { migrationId, timeline } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./timeline.fixture.svelte";

// Phase 6 tasks 22 and 26: the order no filter changes, where "Database is here" goes, an
// unknown status with no actions, a rolled-back row with no Delete, and Delete by keyboard.

const WS = workspaces.owner.id;
const ALLOWED: Access = { allowed: true };
// Rows 195 to 230: the applied run's end and every special row, in one short page.
const seed = timeline.slice(194);
let deleted: string[] = [];

beforeEach(async () => {
  deleted = [];
  worker.use(
    sessionFresh(),
    handle(op.listMigrationsApiV1MigrationsConnectionIdGet, () => structuredClone(seed)),
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, () => ({ schemas: ["public"] })),
    handle(op.listTablesApiV1TablesConnectionIdGet, () => ({ tables: [] })),
    handle(op.deleteMigrationApiV1MigrationsConnectionIdMigrationIdDelete, ({ params }) => {
      deleted.push(String(params.migration_id));
      return new Response(null, { status: 204 });
    })
  );
  await page.viewport(1280, 900);
});

async function show() {
  const screen = await render(Fixture, {
    workspaceId: WS,
    connectionId: CONNECTION_ID,
    seed,
    access: { apply: ALLOWED, create: ALLOWED, revert: ALLOWED },
    lease: { applying: false },
  });
  await expect.element(page.getByTestId("timeline-rows")).toBeVisible();
  return screen;
}

const shownIds = () =>
  page
    .getByTestId("timeline-rows")
    .element()
    .querySelectorAll<HTMLElement>("li[data-testid^='row-']")
    .values()
    .map((li) => li.dataset.testid?.slice(4) ?? "")
    .toArray();

describe("timeline", () => {
  it("places the marker after the last applied row of the active branch, and stays axe clean", async () => {
    const screen = await show();
    const marker = page.getByTestId("database-here").element();
    // Row 204 (an external capture) is the last applied one; 202 was rolled back and 201 is on
    // an archived branch, which the default scope hides.
    expect(marker.previousElementSibling?.getAttribute("data-testid")).toBe(
      `row-${migrationId(204)}`
    );
    await expect.element(page.getByTestId("external")).toBeVisible();
    await expectNoAxeViolations(screen.container);
  });

  it("hides rows without reordering them, and says how many it hides", async () => {
    await show();
    const before = shownIds();
    await page.getByTestId("status-filter").click();
    await page.getByRole("option", { name: "Pending", exact: true }).click();
    const after = shownIds();
    expect(after.length).toBeLessThan(before.length);
    expect(after).toEqual(before.filter((id) => after.includes(id)));
    await expect.element(page.getByTestId("hidden-count")).toBeVisible();
  });

  it("shows an unknown status in the server's words and offers nothing on it", async () => {
    await show();
    const row = page.getByTestId(`row-${migrationId(210)}`);
    await expect.element(row.getByTestId("unknown-status")).toHaveTextContent("Quarantined");
    expect(page.getByTestId(`row-actions-${migrationId(210)}`).elements()).toHaveLength(0);
    // A rolled-back row offers no Delete (ROLLED_BACK_HISTORY_IMMUTABLE) and no Rollback.
    expect(page.getByTestId(`row-actions-${migrationId(202)}`).elements()).toHaveLength(0);
  });

  it("deletes a failed migration by keyboard, through the confirmation", async () => {
    await show();
    const id = migrationId(205);
    page.getByTestId(`row-actions-${id}`).element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByTestId("row-delete")).toBeVisible();
    // Retry apply comes first; Delete is the next item.
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(page.getByTestId("row-delete")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect.element(page.getByTestId(`row-${id}`)).not.toBeInTheDocument();
    expect(deleted).toEqual([id]);
  });

  it("opens Retry apply in the panel by keyboard, with the row's error", async () => {
    await show();
    const id = migrationId(205);
    page.getByTestId(`row-actions-${id}`).element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByTestId("row-apply")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const panel = page.getByRole("complementary");
    await expect.element(panel.getByTestId("apply-panel")).toBeVisible();
    await expect.element(panel.getByTestId("apply-send")).toHaveTextContent("Retry apply");
  });
});
