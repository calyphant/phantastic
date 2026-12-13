import { QueryClient, QueryObserver } from "@tanstack/svelte-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import {
  browserClient,
  getPromotionRun,
  workspace,
  type PromotionRunResponse,
} from "#lib/api/index.ts";
import { acquireSocket, type SocketHandle } from "#lib/features/realtime/registry.ts";
import { migrationsKeys } from "#lib/features/migrations/keys.ts";
import {
  promotionDriftReport,
  promotionItem,
  promotionRun,
} from "#lib/testing/api/fixtures/migrations.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { frame, handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { fakeSockets } from "#lib/testing/realtime/fake-socket.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./promotion-run-socket.fixture.svelte";

// Phase 6 task 69 (D27, D9): the frames move the run's items from `applying` to `applied`.
// The socket is the real `WorkspaceSocket` over a fake transport; its frames reach the
// invalidator, which refetches the open run, and the wizard shows the new item states.

const WS = workspaces.owner.id;
const ME = "11111111-1111-4111-8111-111111111111";
const RUN_ID = promotionRun().id;
const CONN = promotionRun().source_connection_id;
const TARGET_ID = "a0000000-0000-4000-8000-000000000002";

const applyingRun = (): PromotionRunResponse =>
  promotionRun({
    status: "applying",
    drift_report: promotionDriftReport(),
    items: [promotionItem({ status: "applying", target_migration_id: TARGET_ID })],
  });
const appliedRun = (): PromotionRunResponse =>
  promotionRun({
    status: "applied",
    drift_report: promotionDriftReport(),
    items: [promotionItem({ status: "applied", target_migration_id: TARGET_ID })],
  });

let current: PromotionRunResponse;
let client: QueryClient;
let socketHandle: SocketHandle;
let sockets: ReturnType<typeof fakeSockets>;

beforeEach(async () => {
  current = applyingRun();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  sockets = fakeSockets();
  worker.use(
    sessionFresh(),
    handle(op.getPromotionRunApiV1MigrationsPromotionRunsPromotionRunIdGet, () => current)
  );
  socketHandle = acquireSocket({
    workspaceId: WS,
    userId: ME,
    guest: false,
    queryClient: client,
    socket: {
      connect: sockets.connect,
      refresh: async () => new Response(null, { status: 204 }),
      random: () => 0.5,
      now: () => Date.now(),
      isBrowser: true,
    },
  });
  // The refresh runs first; the socket is made once it answers.
  await expect.poll(() => sockets.all.length).toBe(1);
  sockets.latest().open();
  await page.viewport(1440, 900);
});

afterEach(() => {
  socketHandle.release();
  client.clear();
});

const itemFrame = () =>
  frame("migration_promotion_item_applied", {
    actor_id: null,
    connection_id: CONN,
    data: {
      // The frame's checksum is the raw 64-hex digest (`zPromotionItemData`), not the run's
      // `sha256:`-prefixed field: the socket drops a frame that fails the schema.
      bundle_checksum: "0".repeat(64),
      item_id: promotionItem().id,
      promotion_run_id: RUN_ID,
      target_migration_id: TARGET_ID,
    },
    entity_id: promotionItem().id,
    event_id: "e0000000-0000-4000-8000-000000000001",
    migration_id: null,
    type: "governance_event",
    workspace_id: WS,
  });

describe("the promotion run over the socket (task 69)", () => {
  it("moves items from applying to applied on the frames", async () => {
    const scope = workspace(WS);
    const observer = new QueryObserver<PromotionRunResponse>(client, {
      queryKey: migrationsKeys.run(scope, RUN_ID),
      queryFn: () => getPromotionRun(browserClient(scope), RUN_ID),
      staleTime: Infinity,
    });
    const screen = await render(Fixture, {
      client,
      workspaceId: WS,
      run: applyingRun(),
    });
    const off = observer.subscribe((result) => {
      if (result.data) {
        void screen.rerender({ client, workspaceId: WS, run: result.data });
      }
    });
    await expect.element(page.getByTestId("promotion-apply-item")).toHaveTextContent("Applying");
    current = appliedRun();
    sockets.latest().play(itemFrame());
    await expect.element(page.getByTestId("promotion-step-outcome")).toHaveTextContent("Outcome");
    await expect.element(page.getByText("Promotion applied.")).toBeVisible();
    off();
    await expectNoAxeViolations(screen.container);
  });
});
