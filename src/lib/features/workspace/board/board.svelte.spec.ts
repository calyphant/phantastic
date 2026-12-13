import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

// A card's reads and the roster's avatar loads can still be in flight when a test's last assertion
// passes. Under a shuffled order the shared `afterEach` then drops the handlers under them and msw
// reports unhandled requests, so each test waits for its own requests to finish first.
const inFlight = new Set<string>();
const onStart = ({ requestId }: { requestId: string }) => void inFlight.add(requestId);
const onEnd = ({ requestId }: { requestId: string }) => void inFlight.delete(requestId);

afterEach(async () => {
  await expect.poll(() => inFlight.size).toBe(0);
  worker.events.removeListener("request:start", onStart);
  worker.events.removeListener("request:end", onEnd);
});

beforeEach(() => {
  inFlight.clear();
  worker.events.on("request:start", onStart);
  worker.events.on("request:end", onEnd);
  worker.use(
    sessionFresh(),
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

  it("shows the pending-approval count from the summary and reads no approval-requests route (task 80)", async () => {
    worker.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, () =>
        summaryFor([readWriteConnection.id])
      )
    );
    // The board's count comes only from the summary it already reads: the dropped "board card"
    // on GET .../approval-requests would have read once per connection (routes.md, task 88).
    const urls: string[] = [];
    const onRequest = ({ request }: { request: Request }) => void urls.push(request.url);
    worker.events.on("request:start", onRequest);
    render(Fixture, { workspaceId: WS });
    const approvals = page.getByTestId("card-approvals");
    await expect.element(approvals.getByTestId("summary-count")).toHaveTextContent("1");
    await expect.element(approvals.getByText("Production")).toBeVisible();
    worker.events.removeListener("request:start", onRequest);
    // The listener saw the summary read, so the empty filter below is a real observation.
    expect(urls.some((url) => url.includes("/api/v1/connections/summary"))).toBe(true);
    expect(urls.filter((url) => url.includes("approval-requests"))).toHaveLength(0);
  });

  it("shows a loading state first", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, async () => {
        await held;
        return summaryFor([]);
      })
    );
    render(Fixture, { workspaceId: WS });
    expect(document.querySelector("[data-slot=loading-state]")).not.toBeNull();
    // Released so the read ends before the handlers are dropped.
    release();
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

  it("measures each storage pool against its own limit (backups.md)", async () => {
    const GB = 1024 ** 3;
    worker.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, () => summaryFor([])),
      // Managed usage is under the plan's 50 GB; the bucket is over the 20 GB cap the workspace set.
      handle(op.getStorageSummaryApiV1BackupsStorageSummaryGet, () => ({
        calyphant: { backup_count: 14, total_bytes: 12 * GB, oldest: null, newest: null },
        external: { backup_count: 9, total_bytes: 30 * GB, oldest: null, newest: null },
        over_limit: true,
        storage_limit_bytes: 20 * GB,
      }))
    );
    render(Fixture, { workspaceId: WS, showStorage: true });
    const managed = page.getByTestId("usage-storage-managed");
    const external = page.getByTestId("usage-storage-external");
    await expect.element(managed).toHaveTextContent("12 GB of 50 GB");
    await expect.element(external).toHaveTextContent("30 GB of 20 GB");
    await expect.element(external).toHaveTextContent("Over the limit you set for your bucket");
    expect(managed.element().textContent).not.toContain("Over");
    // The pools are never added together against one limit.
    expect(document.body.textContent).not.toContain("42 GB");
  });

  it("shows no bucket figure when the workspace has none", async () => {
    worker.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, () => summaryFor([])),
      handle(op.getStorageSummaryApiV1BackupsStorageSummaryGet, () => ({
        calyphant: { backup_count: 1, total_bytes: 1024, oldest: null, newest: null },
        external: { backup_count: 0, total_bytes: 0, oldest: null, newest: null },
        over_limit: false,
        storage_limit_bytes: null,
      }))
    );
    render(Fixture, { workspaceId: WS, showStorage: true });
    await expect.element(page.getByTestId("usage-storage-managed")).toBeVisible();
    expect(page.getByTestId("usage-storage-external").elements()).toHaveLength(0);
  });

  it("a guest board has the roster only", async () => {
    render(Fixture, { workspaceId: WS, guest: true });
    await expect.element(page.getByText("Ada Lovelace")).toBeVisible();
    expect(page.getByTestId("card-attention").elements()).toHaveLength(0);
    expect(page.getByTestId("card-usage").elements()).toHaveLength(0);
  });
});
