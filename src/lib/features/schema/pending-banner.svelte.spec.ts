import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { RouteId } from "#lib/features/shell/routes.ts";
import { pendingBanner } from "#lib/testing/api/fixtures/schema.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import PendingBanner from "./PendingBanner.svelte";

// Phase 5 task 22 (D4): the pending banner as the server words it. Phase 6 task 32 (D32): it
// links to the latest pending migration once that page exists.

const TIMELINE: RouteId = "/w/[workspaceId]/c/[connectionId]/migrations";
const DETAIL: RouteId = "/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]";
const base = { workspaceId: "w1", connectionId: "c1", pages: new Set<RouteId>() };

describe("PendingBanner", () => {
  it("shows nothing at pending_count 0 or with no banner", async () => {
    await render(PendingBanner, { ...base, banner: { ...pendingBanner, pending_count: 0 } });
    await render(PendingBanner, { ...base, banner: null });
    await expect.element(page.getByTestId("pending-banner")).not.toBeInTheDocument();
  });

  it("shows the counts, the destructive badge and the risk levels", async () => {
    await render(PendingBanner, {
      ...base,
      banner: {
        ...pendingBanner,
        pending_count: 3,
        destructive_migration_count: 1,
        risk_levels: ["normal", "destructive"],
      },
    });
    await expect.element(page.getByText("3 migrations are pending")).toBeVisible();
    await expect
      .element(page.getByTestId("pending-destructive"))
      .toHaveTextContent("1 destructive");
    await expect.element(page.getByTestId("pending-partial")).not.toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it.each([
    { projection_complete: false },
    { projection_confidence: "partial" as const },
    { projection_confidence: "unsupported" as const },
    {
      unsupported_sql_fragments: [
        {
          migration_id: "m",
          reason: "dynamic SQL",
          redacted_sql_snippet: "DO $$",
          statement_index: 0,
        },
      ],
    },
  ])("adds the simulation notice for %o", async (change) => {
    await render(PendingBanner, { ...base, banner: { ...pendingBanner, ...change } });
    await expect.element(page.getByTestId("pending-partial")).toBeVisible();
  });

  it("links to the timeline only when the migrations page exists", async () => {
    await render(PendingBanner, { ...base, banner: pendingBanner });
    await expect
      .element(page.getByRole("link", { name: "Open the timeline" }))
      .not.toBeInTheDocument();
    await render(PendingBanner, { ...base, banner: pendingBanner, pages: new Set([TIMELINE]) });
    await expect
      .element(page.getByRole("link", { name: "Open the timeline" }))
      .toHaveAttribute("href", "/w/w1/c/c1/migrations");
  });

  it("links to the latest pending migration only when its page exists", async () => {
    await render(PendingBanner, { ...base, banner: pendingBanner });
    await expect.element(page.getByTestId("pending-head-link")).not.toBeInTheDocument();
    await render(PendingBanner, { ...base, banner: pendingBanner, pages: new Set([DETAIL]) });
    await expect
      .element(page.getByTestId("pending-head-link"))
      .toHaveAttribute("href", `/w/w1/c/c1/migrations/${pendingBanner.pending_head_migration?.id}`);
  });
});
