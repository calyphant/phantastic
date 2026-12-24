import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { MigrationSeriesActivateResponse } from "#lib/api/index.ts";
import {
  SERIES,
  policyReadWithExplicit,
  seriesTree,
  ungovernedPolicy,
} from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./branch-switcher.fixture.svelte";

// Phase 6 tasks 56 and 57 (D23): one tree read serves the switcher in both headers, the list is
// in the tree's order with inactive branches dimmed, and Make active is gated on the policy's
// editor list — with the key in the query and the answer's counts shown after.

const WS = workspaces.owner.id;
let treeCalls = 0;
let activateUrls: string[] = [];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(async () => {
  treeCalls = 0;
  activateUrls = [];
  worker.use(
    sessionFresh(),
    handle(op.getMigrationSeriesTreeApiV1MigrationsConnectionIdSeriesTreeGet, () => {
      treeCalls += 1;
      return structuredClone(seriesTree);
    }),
    handle(
      op.activateMigrationSeriesApiV1MigrationsConnectionIdSeriesSeriesIdActivatePost,
      async ({ request, params }) => {
        activateUrls.push(request.url);
        const target = seriesTree.items.find((item) => item.id === params.series_id);
        const answer: MigrationSeriesActivateResponse = {
          new_series: structuredClone(target ?? seriesTree.items[1]!),
          previous_series: structuredClone(seriesTree.items[0]!),
          pending_count: target?.pending_count ?? 0,
          warnings: ["Switching changes the branch for everyone."],
        };
        return json(200, answer);
      }
    )
  );
  await page.viewport(1440, 900);
});

const show = (
  role: "owner" | "admin" | "editor" | "viewer",
  policy: typeof ungovernedPolicy | null | undefined,
  count: 1 | 2 = 1
) =>
  render(Fixture, {
    workspaceId: WS,
    connectionId: CONNECTION_ID,
    role,
    policy,
    count,
  });

const pickBilling = async () => {
  await page.getByTestId("branch-switcher-select").click();
  await page.getByRole("option", { name: /billing-v2/ }).click();
};

describe("one tree read (task 56)", () => {
  it("serves two switchers from one request, with the active branch always visible", async () => {
    const screen = await show("admin", ungovernedPolicy, 2);
    await expect
      .element(page.getByTestId("branch-switcher-active").first())
      .toHaveTextContent("Active: main");
    expect(page.getByTestId("branch-switcher-active").elements()).toHaveLength(2);
    expect(treeCalls).toBe(1);
    await expectNoAxeViolations(screen.container);
  });
});

describe("the list (task 57)", () => {
  it("is in the tree's order, with the archived and merged branches dimmed", async () => {
    await show("admin", ungovernedPolicy);
    await page.getByTestId("branch-switcher-select").click();
    await expect.element(page.getByRole("option").first()).toBeVisible();
    expect(
      page
        .getByRole("option")
        .elements()
        .map((element) => element.textContent?.trim().split(/\s+/)[0])
    ).toEqual(["main", "billing-v2", "spike-search", "feature-x"]);
    await expect
      .element(page.getByRole("option", { name: /spike-search/ }))
      .toHaveClass(/(?:^| )opacity-50(?: |$)/);
    await expect
      .element(page.getByRole("option", { name: /feature-x/ }))
      .toHaveClass(/(?:^| )opacity-50(?: |$)/);
    await expect
      .element(page.getByRole("option", { name: /billing-v2/ }))
      .not.toHaveClass(/(?:^| )opacity-50(?: |$)/);
  });
});

describe("Make active (task 57)", () => {
  it("is offered to an editor only when the policy lists editor", async () => {
    await show("editor", ungovernedPolicy);
    await pickBilling();
    await expect.element(page.getByTestId("branch-switcher-make-active")).toBeVisible();
  });

  it("is hidden from an editor when the policy does not list editor", async () => {
    await show("editor", policyReadWithExplicit.effective_policy);
    await pickBilling();
    expect(page.getByTestId("branch-switcher-make-active").elements()).toHaveLength(0);
  });

  it("is hidden from a viewer", async () => {
    await show("viewer", ungovernedPolicy);
    await pickBilling();
    expect(page.getByTestId("branch-switcher-make-active").elements()).toHaveLength(0);
  });

  it("activates with the key in the query and shows the pending count and warnings", async () => {
    const screen = await show("admin", ungovernedPolicy);
    await pickBilling();
    await page.getByTestId("branch-switcher-make-active").click();
    await expect
      .element(page.getByRole("dialog"))
      .toHaveTextContent("Everyone's new migrations on this connection will join billing-v2.");
    await page.getByTestId("branch-switcher-confirm").click();
    await expect
      .element(page.getByTestId("branch-switcher-result"))
      .toHaveTextContent("billing-v2 is now the active branch.");
    await expect
      .element(page.getByTestId("branch-switcher-result"))
      .toHaveTextContent("Pending migrations joining billing-v2: 10");
    await expect
      .element(page.getByTestId("branch-switcher-result"))
      .toHaveTextContent("Switching changes the branch for everyone.");
    expect(activateUrls).toHaveLength(1);
    expect(new URL(activateUrls[0]!).searchParams.get("idempotency_key")).toBeTruthy();
    expect(activateUrls[0]).toContain(SERIES.billing.id);
    await expectNoAxeViolations(screen.container);
  });
});
