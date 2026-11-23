import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import {
  aiCreditsFor,
  rosterFor,
  summaryFor,
  teamLimits,
  workspaces,
} from "#lib/testing/api/fixtures/teams.ts";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./board.fixture.svelte";

// The board's cards (task 20): each loads and fails on its own; "and N more" past 20 items; an AI
// credit refusal hides the figure; a guest board has the roster only.

const WS = workspaces.owner.id;

beforeEach(() => {
  worker.use(
    sessionFresh(),
    // The fixture roster's avatars: no picture, so the initials show.
    http.get("https://cdn.example.com/*", () => new HttpResponse(null, { status: 404 })),
    handle(
      op.listConnectionsApiV1ConnectionsGet,
      () =>
        ({
          items: [readWriteConnection],
          total: 1,
          limit: 100,
          offset: 0,
        }) as never
    ),
    handle(op.limitsApiV1BillingLimitsWorkspaceIdGet, () => teamLimits),
    handle(op.listWorkspaceMembersApiV1TeamsWorkspacesWorkspaceIdMembersGet, () => ({
      members: rosterFor("owner"),
    })),
    handle(op.aiCreditsApiV1BillingWorkspaceWorkspaceIdAiCreditsGet, () => aiCreditsFor(WS))
  );
});

describe("board cards", () => {
  it("shows the exact count and 'and N more', and passes axe", async () => {
    worker.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, () =>
        summaryFor([readWriteConnection.id])
      )
    );
    const { container } = render(Fixture, { workspaceId: WS });
    await expect.element(page.getByText("and 3 more")).toBeVisible();
    await expect.element(page.getByTestId("usage-ai")).toHaveTextContent("1,840");
    await expectNoAxeViolations(container);
  });

  it("shows a loading state first", async () => {
    worker.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, () => new Promise(() => {}))
    );
    render(Fixture, { workspaceId: WS });
    expect(document.querySelector("[data-slot=loading-state]")).not.toBeNull();
  });

  it("fails one card while the others render, and never shows zero", async () => {
    worker.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, () =>
        problem(400, { code: "SOMETHING" })
      )
    );
    render(Fixture, { workspaceId: WS });
    await expect.element(page.getByText("Ada Lovelace")).toBeVisible();
    await expect.element(page.getByTestId("usage-members")).toBeVisible();
    await expect
      .poll(() => document.querySelectorAll("[data-testid=card-attention] [role=alert]").length)
      .toBeGreaterThan(0);
    expect(page.getByTestId("summary-count").elements()).toHaveLength(0);
  });

  it("hides the AI credit figure on a 403 (D13)", async () => {
    worker.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, () => summaryFor([])),
      handle(op.aiCreditsApiV1BillingWorkspaceWorkspaceIdAiCreditsGet, () =>
        problem(403, { code: "INSUFFICIENT_ROLE" })
      )
    );
    render(Fixture, { workspaceId: WS });
    await expect.element(page.getByTestId("usage-members")).toBeVisible();
    expect(page.getByTestId("usage-ai").elements()).toHaveLength(0);
  });

  it("a guest board has the roster only", async () => {
    render(Fixture, { workspaceId: WS, guest: true });
    await expect.element(page.getByText("Ada Lovelace")).toBeVisible();
    expect(page.getByTestId("card-attention").elements()).toHaveLength(0);
    expect(page.getByTestId("card-usage").elements()).toHaveLength(0);
  });
});
