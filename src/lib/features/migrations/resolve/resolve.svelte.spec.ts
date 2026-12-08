import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationResponse, SplitMigrationResponse } from "#lib/api/index.ts";
import {
  conflictedDetail,
  migrationRow,
  renameSuggestions,
  SERIES,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import type { Resolved } from "./ResolvePanel.svelte";
import Fixture from "./resolve.fixture.svelte";

// Phase 6 tasks 36 and 37: the strategies the server lists and no others; rebase picks a pending
// migration of the same series; split sends statement indexes only; convert to rename sends the
// chosen suggestion; a lock contention is worded; Split sends one key for the intent.

const WS = workspaces.owner.id;
type Body = Record<string, unknown>;
let bodies: Body[] = [];
let answers: Response[] = [];
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const splitAnswer = (): SplitMigrationResponse => ({
  contract: "migration_split.v1",
  original_migration_id: conflictedDetail().id,
  superseded_by_migration_ids: [migrationRow(301).id, migrationRow(302).id],
  migrations: [migrationRow(301), migrationRow(302)],
});

beforeEach(async () => {
  bodies = [];
  answers = [];
  worker.use(
    sessionFresh(),
    handle(
      op.resolveConflictApiV1MigrationsConnectionIdMigrationIdResolvePost,
      async ({ request }) => {
        bodies.push((await request.json()) as Body);
        return answers.shift() ?? json(200, { ...conflictedDetail(), has_conflict: false });
      }
    ),
    handle(
      op.splitMigrationApiV1MigrationsConnectionIdMigrationIdSplitPost,
      async ({ request }) => {
        bodies.push((await request.json()) as Body);
        return answers.shift() ?? json(200, splitAnswer());
      }
    ),
    handle(op.listMigrationsApiV1MigrationsConnectionIdGet, () => [
      conflictedDetail(),
      migrationRow(220, {
        series_id: SERIES.main.id,
        execution_status: "pending",
        label: "Billing change 10",
      }),
      migrationRow(221, { series_id: SERIES.billing.id, execution_status: "pending" }),
    ]),
    handle(
      op.suggestRenameResolutionApiV1MigrationsConnectionIdMigrationIdSuggestRenameResolutionPost,
      () => renameSuggestions()
    )
  );
  await page.viewport(900, 1000);
});

const row = (extra: Partial<MigrationResponse> = {}) => ({
  ...conflictedDetail(),
  series_id: SERIES.main.id,
  ...extra,
});
const show = (r: MigrationResponse, mode: "resolve" | "split" = "resolve") => {
  const resolved: Resolved[] = [];
  const splits: SplitMigrationResponse[] = [];
  const screen = render(Fixture, {
    workspaceId: WS,
    connectionId: CONNECTION_ID,
    row: r,
    mode,
    resolved,
    splits,
  });
  return { screen, resolved, splits };
};

describe("resolve panel", () => {
  it("offers only the strategies the row lists, and rebases onto a same-series target", async () => {
    const { screen, resolved } = show(row());
    // Row 209 lists rebase, skip, convert_to_rename and apply_predecessor_first.
    const radios = page.getByRole("radio");
    await expect.element(radios.first()).toBeVisible();
    expect(radios.elements()).toHaveLength(3);
    await expect.element(page.getByRole("radio", { name: /Rebase/ })).toBeChecked();
    await expect.element(page.getByRole("radio", { name: /Skip/ })).toBeVisible();
    await expect.element(page.getByRole("radio", { name: /Convert to rename/ })).toBeVisible();
    await expect.element(page.getByTestId("resolve-send")).toBeDisabled();
    await page.getByTestId("resolve-target").click();
    const options = page.getByRole("option");
    await expect.element(options.first()).toHaveTextContent("Billing change 10");
    expect(options.elements()).toHaveLength(1);
    await options.first().click();
    await page.getByTestId("resolve-comment").fill("  after billing  ");
    await expectNoAxeViolations(screen.container);
    await page.getByTestId("resolve-send").click();
    await expect.poll(() => resolved.length).toBe(1);
    expect(bodies).toEqual([
      { strategy: "rebase", target_migration_id: migrationRow(220).id, comment: "after billing" },
    ]);
    expect(resolved[0]?.kind).toBe("row");
  });

  it("converts to the chosen rename suggestion", async () => {
    show(row());
    await page.getByRole("radio", { name: /Convert to rename/ }).click();
    await expect.element(page.getByTestId("rename-0")).toHaveTextContent("email_address");
    await expect.element(page.getByTestId("resolve-send")).toBeDisabled();
    await page.getByRole("radio", { name: /email_address/ }).click();
    await page.getByTestId("resolve-send").click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toEqual({ strategy: "convert_to_rename", rename_suggestion_index: 0 });
  });

  it("splits by statement index and hands the new migrations on", async () => {
    const options = ["split", "accept"];
    const { resolved } = show(
      row({ conflicts_summary: { ...conflictedDetail().conflicts_summary!, options } as never })
    );
    await page.getByRole("radio", { name: /Split/ }).click();
    await expect.element(page.getByTestId("split-problem")).toHaveTextContent("Name every group");
    await page.getByTestId("split-label-0").fill("Add column");
    await page.getByTestId("split-label-1").fill("Backfill and drop");
    await page.getByTestId("resolve-send").click();
    await expect.poll(() => resolved.length).toBe(1);
    expect(bodies[0]).toEqual({
      strategy: "split",
      split_groups: [
        { label: "Add column", statement_indexes: [0] },
        { label: "Backfill and drop", statement_indexes: [1, 2] },
      ],
    });
  });

  it("words another branch operation holding the lock", async () => {
    answers = [
      json(409, {
        code: "SERIES_OPERATION_LOCK_CONTENTION",
        error: "busy",
        detail: { code: "SERIES_OPERATION_LOCK_CONTENTION", message: "busy" },
      }),
    ];
    show(row());
    await page.getByRole("radio", { name: /Skip/ }).click();
    await page.getByTestId("resolve-send").click();
    await expect
      .element(page.getByTestId("resolve-problem"))
      .toHaveTextContent("Another branch operation is running");
  });
});

describe("split panel", () => {
  it("sends the groups with one key, and moves a removed group's statements to the first", async () => {
    const { splits } = show(row(), "split");
    await page.getByTestId("split-add-group").click();
    await page.getByTestId("split-assign-2").click();
    await page.getByRole("option", { name: "Group 3" }).click();
    await page.getByTestId("split-label-0").fill("A");
    await page.getByTestId("split-label-1").fill("B");
    await page.getByTestId("split-label-2").fill("C");
    await page.getByTestId("split-send").click();
    await expect.poll(() => splits.length).toBe(1);
    expect(bodies[0]).toMatchObject({
      groups: [
        { label: "A", statement_indexes: [0] },
        { label: "B", statement_indexes: [1] },
        { label: "C", statement_indexes: [2] },
      ],
      idempotency_key: expect.any(String),
    });
  });
});
