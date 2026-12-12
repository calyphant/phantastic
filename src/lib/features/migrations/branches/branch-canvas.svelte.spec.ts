import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationSeriesTreeResponse } from "#lib/api/index.ts";
import {
  buildBranchGraph,
  migrationNodeId,
  seriesNodeId,
} from "#lib/domain/migrations/branches.ts";
import {
  SERIES,
  migrationId,
  seriesById,
  seriesMigration,
  timeline,
} from "#lib/testing/api/fixtures/migrations.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./branch-canvas.fixture.svelte";

// Phase 6 task 58 (D24): the canvas lays out every edge kind with the real ELK worker — chain,
// fork, merge, conflict and dashed lineage — and a node click opens its branch.

const smallTree: MigrationSeriesTreeResponse = {
  active_series_id: SERIES.main.id,
  conflict_edges: [
    {
      migration_id: migrationId(2),
      blocker_migration_id: migrationId(211),
      severity: "review_required",
      code: "SAME_COLUMN_CONFLICT",
    },
  ],
  contract: "migration_series_tree.v1",
  items: [
    {
      ...seriesById(SERIES.main.id),
      migrations: [
        seriesMigration(timeline[0]!, null),
        {
          ...seriesMigration(timeline[1]!, migrationId(1)),
          superseded_by_migration_id: migrationId(211),
        },
      ],
    },
    {
      ...seriesById(SERIES.billing.id),
      base_migration_id: migrationId(1),
      migrations: [seriesMigration(timeline[210]!, null)],
    },
    {
      ...seriesById(SERIES.feature.id),
      base_migration_id: migrationId(1),
      merged_into_series_id: SERIES.main.id,
      merged_into_migration_id: migrationId(1),
      head_migration: seriesMigration(timeline[211]!, migrationId(1)),
      tail_migration: seriesMigration(timeline[211]!, migrationId(1)),
      migrations: [seriesMigration(timeline[211]!, migrationId(1))],
    },
  ],
  limit: 500,
  offset: 0,
  total: 3,
};

const graph = buildBranchGraph(smallTree);

beforeEach(async () => {
  await page.viewport(1440, 900);
});

describe("the canvas (task 58)", () => {
  it("lays out every edge kind, left to right", async () => {
    const screen = await render(Fixture, { graph });
    const canvas = page.getByRole("group", { name: "Branch canvas" });
    await expect.element(canvas, { timeout: 60_000 }).toHaveAttribute("aria-busy", "false");
    // The nodes are buttons with the migration's label.
    await expect
      .element(page.getByTestId(`branch-canvas-node-${migrationNodeId(migrationId(211))}`))
      .toHaveTextContent("Billing change 1");
    // A series node shows its status as a badge, never a capitalised wire value.
    await expect
      .element(page.getByTestId(`branch-canvas-node-${seriesNodeId(SERIES.main.id)}`))
      .toHaveTextContent("Active");
    // Svelte Flow draws edges only after it has measured the nodes, so the routes are waited
    // for, not read once.
    const routeOf = (edge: string) =>
      document.querySelector(`[data-id="${edge}"] path.svelte-flow__edge-path`)?.getAttribute("d");
    const edges: Record<string, string> = {
      chain: `chain:${migrationNodeId(migrationId(1))}->${migrationNodeId(migrationId(2))}`,
      fork: `fork:${migrationNodeId(migrationId(1))}->${migrationNodeId(migrationId(211))}`,
      merge: `merge:${migrationNodeId(migrationId(212))}->${seriesNodeId(SERIES.main.id)}`,
      conflict: `conflict:${migrationNodeId(migrationId(2))}->${migrationNodeId(migrationId(211))}`,
      lineage: `lineage:${migrationNodeId(migrationId(2))}->${migrationNodeId(migrationId(211))}`,
    };
    for (const id of Object.values(edges)) {
      await expect.poll(() => routeOf(id)).toMatch(/^M [\d.]+ [\d.]+ L /);
    }
    const source = page
      .getByTestId(`branch-canvas-node-${migrationNodeId(migrationId(1))}`)
      .elements()[0]
      ?.getBoundingClientRect();
    const target = page
      .getByTestId(`branch-canvas-node-${migrationNodeId(migrationId(211))}`)
      .elements()[0]
      ?.getBoundingClientRect();
    expect(source).not.toBeUndefined();
    expect(target).not.toBeUndefined();
    expect(target!.x).toBeGreaterThan(source!.x);
    await expectNoAxeViolations(screen.container);
  });

  it("opens the node's branch on click", async () => {
    await render(Fixture, { graph });
    const canvas = page.getByRole("group", { name: "Branch canvas" });
    await expect.element(canvas, { timeout: 60_000 }).toHaveAttribute("aria-busy", "false");
    // The flow pans the graph, so the node can sit outside the page viewport; a DOM click
    // reaches it the way a keyboard Enter would, without scrolling the page.
    (
      page
        .getByTestId(`branch-canvas-node-${migrationNodeId(migrationId(211))}`)
        .elements()[0] as HTMLElement
    ).click();
    await expect.element(page.getByTestId("canvas-selected")).toHaveTextContent(SERIES.billing.id);
  });
});
