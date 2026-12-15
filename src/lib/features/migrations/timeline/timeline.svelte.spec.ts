import { beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { Access } from "#lib/domain/access/can.ts";
import type { HistoryDiffResponse } from "#lib/api/index.ts";
import { migrationId, timeline } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./timeline.fixture.svelte";

// Phase 6 tasks 22 and 26: the order no filter changes, where "Database is here" goes, an
// unknown status with no actions, a rolled-back row with no Delete, and Delete by keyboard.
// Task 63: "Compare schema at these points" picks two rows, opens the history-diff panel, and
// the panel sends the two versions and the semantic flag.

const WS = workspaces.owner.id;
const ALLOWED: Access = { allowed: true };
// Rows 195 to 230: the applied run's end and every special row, in one short page.
const seed = timeline.slice(194);
let deleted: string[] = [];
let historyDiffBodies: Record<string, unknown>[] = [];
const versionOf = (n: number) => timeline.find((row) => row.id === migrationId(n))!.version;
const V200 = versionOf(200);
const V205 = versionOf(205);
const historyDiffResponse: HistoryDiffResponse = {
  from_version: V200,
  to_version: V205,
  migration_count: 5,
  changes: [
    {
      kind: "column_added",
      object_type: "column",
      object_name: "bio",
      table_name: "users",
      is_destructive: false,
      detail: "Added column bio to users.",
      migration_label: null,
      migration_order_index: null,
      migration_version: V205,
      sql: null,
    },
  ],
  up_sql: "ALTER TABLE public.users ADD COLUMN bio text;",
  down_sql: null,
  has_destructive_changes: false,
  summary: "1 change between the two points: 1 column added.",
};

beforeEach(async () => {
  deleted = [];
  historyDiffBodies = [];
  worker.use(
    sessionFresh(),
    handle(op.listMigrationsApiV1MigrationsConnectionIdGet, () => structuredClone(seed)),
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, () => ({ schemas: ["public"] })),
    handle(op.listTablesApiV1TablesConnectionIdGet, () => ({ tables: [] })),
    handle(op.deleteMigrationApiV1MigrationsConnectionIdMigrationIdDelete, ({ params }) => {
      deleted.push(String(params.migration_id));
      return new Response(null, { status: 204 });
    }),
    handle(op.migrationHistoryDiffApiV1SchemaConnectionIdHistoryDiffPost, async ({ request }) => {
      historyDiffBodies.push((await request.json()) as Record<string, unknown>);
      return structuredClone(historyDiffResponse);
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

  it("shows why a record refuses a rollback, in words", async () => {
    await show();
    await expect
      .element(page.getByTestId(`row-${migrationId(203)}`).getByTestId("row-rollback-blocked"))
      .toHaveTextContent("Rollback blocked: Baseline migrations cannot be rolled back.");
  });

  it("shows an unknown status in the server's words and offers nothing on it", async () => {
    await show();
    const row = page.getByTestId(`row-${migrationId(210)}`);
    await expect.element(row.getByTestId("unknown-status")).toHaveTextContent("Quarantined");
    expect(page.getByTestId(`row-actions-${migrationId(210)}`).elements()).toHaveLength(0);
    // A rolled-back row offers no Delete (ROLLED_BACK_HISTORY_IMMUTABLE) and no Rollback.
    expect(page.getByTestId(`row-actions-${migrationId(202)}`).elements()).toHaveLength(0);
  });

  it("shows Unknown for an unknown status the server gave no label for, never the raw value", async () => {
    const unlabeled = structuredClone(seed);
    unlabeled.find((item) => item.id === migrationId(210))!.status_label = null;
    worker.use(
      handle(op.listMigrationsApiV1MigrationsConnectionIdGet, () => structuredClone(unlabeled))
    );
    const screen = await render(Fixture, {
      workspaceId: WS,
      connectionId: CONNECTION_ID,
      seed: unlabeled,
      access: { apply: ALLOWED, create: ALLOWED, revert: ALLOWED },
      lease: { applying: false },
    });
    await expect.element(page.getByTestId("timeline-rows")).toBeVisible();
    const row = page.getByTestId(`row-${migrationId(210)}`);
    await expect.element(row.getByText("Unknown")).toBeVisible();
    expect(row.element().textContent).not.toContain("quarantined");
    await expectNoAxeViolations(screen.container);
  });

  it("deletes a failed migration by keyboard, through the confirmation", async () => {
    await show();
    const id = migrationId(205);
    page.getByTestId(`row-actions-${id}`).element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByTestId("row-delete")).toBeVisible();
    // Retry apply comes first, then Compare schema at these points; Delete is the third item.
    await userEvent.keyboard("{ArrowDown}");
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

  it("comparing schema at two points sends the two versions and the semantic flag", async () => {
    const screen = await show();
    const first = migrationId(200);
    const second = migrationId(205);
    page.getByTestId(`row-actions-${first}`).element().focus();
    await userEvent.keyboard("{Enter}");
    await page.getByTestId("row-compare-points").click();
    await expect.element(page.getByTestId("compare-first-point")).toBeVisible();
    expect(historyDiffBodies).toHaveLength(0);
    page.getByTestId(`row-actions-${second}`).element().focus();
    await userEvent.keyboard("{Enter}");
    await page.getByTestId("row-compare-points").click();
    const panel = page.getByRole("complementary");
    await expect.element(panel.getByTestId("history-diff-panel")).toBeVisible();
    await expect
      .element(panel.getByText("1 change between the two points: 1 column added."))
      .toBeVisible();
    // The change's bare object name is shown once, under its table — never doubled.
    await expect.element(panel.getByText("users.bio")).toBeVisible();
    expect(historyDiffBodies).toHaveLength(1);
    expect(historyDiffBodies[0]).toEqual({
      from_version: V200,
      to_version: V205,
      semantic: false,
    });
    await expect.element(panel.getByText("5 migrations between these points.")).toBeVisible();
    await panel.getByTestId("history-diff-semantic").click();
    await expect.element(panel.getByText("5 changes between these points.")).toBeVisible();
    expect(historyDiffBodies).toHaveLength(2);
    expect(historyDiffBodies[1]).toEqual({
      from_version: V200,
      to_version: V205,
      semantic: true,
    });
    await expectNoAxeViolations(screen.container);
  });

  it("picking the later row first still diffs forward", async () => {
    await show();
    page
      .getByTestId(`row-actions-${migrationId(205)}`)
      .element()
      .focus();
    await userEvent.keyboard("{Enter}");
    await page.getByTestId("row-compare-points").click();
    page
      .getByTestId(`row-actions-${migrationId(200)}`)
      .element()
      .focus();
    await userEvent.keyboard("{Enter}");
    await page.getByTestId("row-compare-points").click();
    const panel = page.getByRole("complementary");
    await expect.element(panel.getByTestId("history-diff-panel")).toBeVisible();
    await expect
      .element(panel.getByText("1 change between the two points: 1 column added."))
      .toBeVisible();
    expect(historyDiffBodies).toHaveLength(1);
    expect(historyDiffBodies[0]).toEqual({
      from_version: V200,
      to_version: V205,
      semantic: false,
    });
  });

  // The server provisions the scratch itself (2026-12-13, backend question 90): the panel
  // sends the semantic flag only, never a scratch URL, and a refused replay shows the
  // server's reason honestly.
  it("a refused semantic diff shows the server's reason", async () => {
    worker.use(
      handle(op.migrationHistoryDiffApiV1SchemaConnectionIdHistoryDiffPost, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        historyDiffBodies.push(body);
        if (body.semantic === true) {
          return new Response(
            JSON.stringify({
              code: "SCRATCH_SQL_REFUSED",
              error: "The stored migration holds a statement the scratch guard refuses.",
              detail: {
                code: "SCRATCH_SQL_REFUSED",
                message: "The stored migration holds a statement the scratch guard refuses.",
              },
            }),
            { status: 400, headers: { "content-type": "application/json" } }
          );
        }
        return structuredClone(historyDiffResponse);
      })
    );
    await show();
    page
      .getByTestId(`row-actions-${migrationId(200)}`)
      .element()
      .focus();
    await userEvent.keyboard("{Enter}");
    await page.getByTestId("row-compare-points").click();
    page
      .getByTestId(`row-actions-${migrationId(205)}`)
      .element()
      .focus();
    await userEvent.keyboard("{Enter}");
    await page.getByTestId("row-compare-points").click();
    const panel = page.getByRole("complementary");
    await expect.element(panel.getByTestId("history-diff-panel")).toBeVisible();
    await panel.getByTestId("history-diff-semantic").click();
    await expect
      .element(panel.getByText("The stored migration holds a statement the scratch guard refuses."))
      .toBeVisible();
    expect(historyDiffBodies).toHaveLength(2);
    expect(historyDiffBodies[1]).toEqual({
      from_version: V200,
      to_version: V205,
      semantic: true,
    });
  });

  // Last: a 429 pauses the shared diff pause for the rest of this file's session, so no
  // history-diff read after this one would fire.
  it("a 429 pauses the history-diff panel", async () => {
    worker.use(
      handle(
        op.migrationHistoryDiffApiV1SchemaConnectionIdHistoryDiffPost,
        () =>
          new Response(JSON.stringify({ code: "RATE_LIMITED", message: "Slow down." }), {
            status: 429,
            headers: { "content-type": "application/json", "retry-after": "30" },
          })
      )
    );
    await show();
    page
      .getByTestId(`row-actions-${migrationId(200)}`)
      .element()
      .focus();
    await userEvent.keyboard("{Enter}");
    await page.getByTestId("row-compare-points").click();
    page
      .getByTestId(`row-actions-${migrationId(205)}`)
      .element()
      .focus();
    await userEvent.keyboard("{Enter}");
    await page.getByTestId("row-compare-points").click();
    const panel = page.getByRole("complementary");
    await expect.element(panel.getByTestId("history-diff-paused")).toBeVisible();
  });
});
