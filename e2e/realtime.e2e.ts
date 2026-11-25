import type { APIRequestContext, Page } from "@playwright/test";
import {
  baselineRequiredConnection,
  readWriteConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { expect, resetMock, test } from "./fixtures/session.ts";

// The workspace socket end to end: the mock's socket (`mock-api/socket-hub.ts`), our bridge
// (`/api/ws/{id}`), `WorkspaceSocket` and the invalidation map. A connection event refreshes the
// connection it names and no other (task 29), the server's ping is answered, and a 4003 close
// ends the person's access with a notice.

const MOCK = "http://localhost:4174";
const WS = workspaces.owner.id;
const overview = (id: string) => `/w/${WS}/c/${id}`;

interface Snapshot {
  open: number;
  received: unknown[];
}
const socketOf = async (request: APIRequestContext): Promise<Snapshot> =>
  (await (await request.get(`${MOCK}/__mock/ws/${WS}`)).json()) as Snapshot;

/** Wait until the page's socket is open, so an emitted frame has somewhere to go. */
async function socketOpen(request: APIRequestContext) {
  await expect.poll(async () => (await socketOf(request)).open).toBeGreaterThan(0);
}

const emit = (request: APIRequestContext, frame: object) =>
  request.post(`${MOCK}/__mock/ws/emit`, { data: { workspaceId: WS, frame } });

const lifecycle = (connectionId: string) => ({
  event: "connection_lifecycle_changed",
  workspace_id: WS,
  connection_id: connectionId,
  entity_id: connectionId,
  lifecycle_state: "ready",
  status: "active",
  emitted_at: new Date().toISOString(),
});

/** The detail reads of one connection the browser makes from now on. */
function detailReads(page: Page, id: string): string[] {
  const reads: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "GET" && new URL(r.url()).pathname === `/api/v1/connections/${id}`)
      reads.push(r.url());
  });
  return reads;
}

test.beforeEach(async ({ request }) => resetMock(request));

test("a lifecycle event refreshes the open connection at once", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const id = baselineRequiredConnection.id;
  await page.goto(overview(id));
  await expect(page.getByTestId("baseline-panel")).toHaveAttribute("data-state", "in-flight");
  await socketOpen(request);
  await request.post(`${MOCK}/__mock/connections/${id}/ready`);
  await emit(request, lifecycle(id));
  // Well before the fallback poll's 30 seconds.
  await expect(page.getByTestId("baseline-panel")).toHaveCount(0, { timeout: 5_000 });
  await expect(page.getByTestId("status-card")).toContainText("Ready");
});

test("an event for another connection leaves this one alone", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  const id = baselineRequiredConnection.id;
  await page.goto(overview(id));
  await expect(page.getByTestId("baseline-panel")).toBeVisible();
  await socketOpen(request);
  const reads = detailReads(page, id);
  await emit(request, lifecycle(readWriteConnection.id));
  // The list is invalidated for any connection event; this connection's detail is not.
  await page.waitForTimeout(1_500);
  expect(reads).toEqual([]);
  // The same event for this connection does read it.
  await emit(request, lifecycle(id));
  await expect.poll(() => reads.length).toBeGreaterThan(0);
});

test("the server's ping is answered with a pong", async ({ page, request, signedIn }) => {
  void signedIn;
  await page.goto(overview(readWriteConnection.id));
  await socketOpen(request);
  await emit(request, { type: "ping" });
  await expect
    .poll(async () => (await socketOf(request)).received)
    .toContainEqual({ type: "pong" });
});

test("a 4003 close ends access to the workspace with a notice", async ({
  page,
  request,
  signedIn,
}) => {
  void signedIn;
  await page.goto(overview(readWriteConnection.id));
  await socketOpen(request);
  await request.post(`${MOCK}/__mock/ws/close`, { data: { workspaceId: WS, code: 4003 } });
  await page.waitForURL((url) => !url.pathname.startsWith(`/w/${WS}`));
  await expect(page.getByText("Your access to this workspace ended.")).toBeVisible();
});
