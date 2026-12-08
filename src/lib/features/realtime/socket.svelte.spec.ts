import { QueryClient } from "@tanstack/svelte-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Scope } from "#lib/api/index.ts";
import { frame } from "#lib/testing/api/handlers.ts";
import { fakeSockets } from "#lib/testing/realtime/fake-socket.ts";
import { subscribe } from "./dispatch.ts";
import { acquireSocket } from "./registry.ts";
import { WorkspaceSocket, type SocketOptions } from "./socket.svelte.ts";

const WS = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
const OTHER_WS = "7d2a4b86-1c53-4f7e-8a90-3e6d5c1b9f22";
const ME = "11111111-1111-4111-8111-111111111111";
const SOMEONE = "22222222-2222-4222-8222-222222222222";
const CONN = "44444444-4444-4444-8444-444444444444";
const OTHER_CONN = "55555555-5555-4555-8555-555555555555";

const noContent = () => new Response(null, { status: 204 });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Let the awaited refresh and the socket creation run. */
const settle = () => vi.advanceTimersByTimeAsync(0);

function setup(overrides: Partial<SocketOptions> = {}) {
  const sockets = fakeSockets();
  const refresh = vi.fn(async (_scope: Scope) => noContent());
  const options = {
    workspaceId: WS,
    userId: ME,
    guest: false,
    onEvent: vi.fn(),
    onUnknown: vi.fn(),
    onKill: vi.fn(),
    onToast: vi.fn(),
    report: vi.fn(),
    connect: sockets.connect,
    refresh,
    // The midpoint of the jitter: every wait is exactly its ladder step.
    random: () => 0.5,
    now: () => Date.now(),
    isBrowser: true,
    ...overrides,
  } satisfies SocketOptions;
  const socket = new WorkspaceSocket(options);
  return { socket, sockets, refresh, options };
}

async function connected(overrides: Partial<SocketOptions> = {}) {
  const ctx = setup(overrides);
  ctx.socket.start();
  await settle();
  ctx.sockets.latest().open();
  return ctx;
}

/** Waits, in ms, between each close and the next socket, for `closes` closes with `code`. */
async function ladder(code: number, closes: number) {
  const { sockets, refresh } = await connected();
  const waits: number[] = [];
  for (let index = 0; index < closes; index++) {
    sockets.latest().serverClose(code);
    const before = sockets.all.length;
    let waited = 0;
    while (sockets.all.length === before && waited < 60_000) {
      await vi.advanceTimersByTimeAsync(500);
      waited += 500;
    }
    waits.push(waited);
    // Every reconnect asked for a fresh token first.
    expect(refresh).toHaveBeenCalledTimes(sockets.all.length);
    // Fails before it opens, so the ladder keeps climbing.
    sockets.latest().open();
  }
  return waits;
}

describe("WorkspaceSocket, connecting", () => {
  it("refreshes the workspace token, then connects to the bridge", async () => {
    const { socket, sockets, refresh } = await connected();
    expect(refresh).toHaveBeenCalledWith({ kind: "workspace", workspaceId: WS });
    expect(sockets.all).toHaveLength(1);
    expect(new URL(sockets.latest().url).pathname).toBe(`/api/ws/${WS}`);
    expect(socket.status).toBe("connected");
  });

  it("opens once when started twice during the refresh", async () => {
    const { socket, sockets } = setup();
    socket.start();
    socket.start();
    await settle();
    expect(sockets.all).toHaveLength(1);
  });

  it("does nothing on the server", async () => {
    const { socket, sockets, refresh } = setup({ isBrowser: false });
    socket.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refresh).not.toHaveBeenCalled();
    expect(sockets.all).toHaveLength(0);
  });
});

describe("WorkspaceSocket, close codes", () => {
  it.each([4001, 1009])("%i stops and is reported as a client bug", async (code) => {
    const { socket, sockets, options } = await connected();
    sockets.latest().serverClose(code);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets.all).toHaveLength(1);
    expect(socket.status).toBe("stopped");
    expect(options.report).toHaveBeenCalledOnce();
    expect(options.onKill).not.toHaveBeenCalled();
  });

  it("4003 stops and ends the workspace session", async () => {
    const { socket, sockets, options } = await connected();
    sockets.latest().serverClose(4003);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets.all).toHaveLength(1);
    expect(socket.status).toBe("stopped");
    expect(options.onKill).toHaveBeenCalledWith("workspace_access_ended");
  });

  it.each([4009, 1008])("%i backs off 5, 10, 20, then 30 seconds", async (code) => {
    expect(await ladder(code, 6)).toEqual([5_000, 10_000, 20_000, 30_000, 30_000, 30_000]);
  });

  it.each([1000, 1001, 1006, 4500])("%i backs off 1, 2, 4, 8, then 30 seconds", async (code) => {
    expect(await ladder(code, 6)).toEqual([1_000, 2_000, 4_000, 8_000, 30_000, 30_000]);
  });

  it("spreads each wait by up to 20 percent with the seeded jitter", async () => {
    const low = await connected({ random: () => 0 });
    low.sockets.latest().serverClose(4009);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(low.sockets.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(low.sockets.all).toHaveLength(2);

    const high = await connected({ random: () => 1 });
    high.sockets.latest().serverClose(4009);
    await vi.advanceTimersByTimeAsync(5_999);
    expect(high.sockets.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(high.sockets.all).toHaveLength(2);
  });

  it("starts the ladder again after a connection that stayed up", async () => {
    const { sockets } = await connected();
    sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    sockets.latest().open();
    sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sockets.all).toHaveLength(3);
    sockets.latest().open();
    await vi.advanceTimersByTimeAsync(30_000);
    sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets.all).toHaveLength(4);
  });

  it("retries a failed handshake with a fresh token", async () => {
    const { socket, sockets, refresh } = setup();
    socket.start();
    await settle();
    sockets.latest().failHandshake();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(sockets.all).toHaveLength(2);
  });
});

describe("WorkspaceSocket, refresh before reconnect", () => {
  it("leaves the workspace when the refresh is refused", async () => {
    const refresh = vi
      .fn<(scope: Scope) => Promise<Response>>()
      .mockResolvedValueOnce(noContent())
      .mockResolvedValueOnce(json(403, { code: "workspace_unavailable" }));
    const { socket, sockets, options } = await connected({ refresh });
    sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets.all).toHaveLength(1);
    expect(socket.status).toBe("stopped");
    expect(options.onKill).toHaveBeenCalledWith("workspace_access_ended");
  });

  it("stops quietly when the session has ended", async () => {
    const refresh = vi
      .fn<(scope: Scope) => Promise<Response>>()
      .mockResolvedValueOnce(noContent())
      .mockResolvedValueOnce(json(401, { code: "session_ended" }));
    const { socket, sockets, options } = await connected({ refresh });
    sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets.all).toHaveLength(1);
    expect(socket.status).toBe("stopped");
    expect(options.onKill).not.toHaveBeenCalled();
  });

  it("keeps backing off while the API is unreachable", async () => {
    const refresh = vi
      .fn<(scope: Scope) => Promise<Response>>()
      .mockResolvedValueOnce(noContent())
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValue(noContent());
    const { sockets } = await connected({ refresh });
    sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sockets.all).toHaveLength(2);
  });
});

describe("WorkspaceSocket, offline", () => {
  it("waits without a timer while offline and reconnects at once on wake", async () => {
    let online = true;
    const { socket, sockets } = await connected({ isOnline: () => online });
    // A failed reconnect climbs the ladder, then the connection drops entirely.
    sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    sockets.latest().failHandshake();
    online = false;
    await vi.advanceTimersByTimeAsync(2_000);
    sockets.latest().failHandshake();
    const before = sockets.all.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sockets.all).toHaveLength(before);
    expect(socket.status).toBe("reconnecting");
    online = true;
    socket.wake();
    await settle();
    expect(sockets.all).toHaveLength(before + 1);
    sockets.latest().open();
    expect(socket.status).toBe("connected");
    // The wait after the next drop starts the ladder again.
    sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets.all).toHaveLength(before + 2);
  });

  it("wake does nothing while connected, connecting or stopped", async () => {
    const { socket, sockets } = await connected();
    socket.wake();
    await settle();
    expect(sockets.all).toHaveLength(1);
    socket.close();
    socket.wake();
    await settle();
    expect(sockets.all).toHaveLength(1);
  });
});

describe("WorkspaceSocket, status", () => {
  it("is reconnecting at once and shows the banner after 5 seconds", async () => {
    const { socket, sockets } = await connected();
    sockets.latest().serverClose(4009);
    expect(socket.status).toBe("reconnecting");
    expect(socket.reconnectingSince).not.toBeNull();
    expect(socket.reconnectingLong).toBe(false);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(socket.reconnectingLong).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.reconnectingLong).toBe(true);
    sockets.latest().open();
    expect(socket.status).toBe("connected");
    expect(socket.reconnectingLong).toBe(false);
    expect(socket.reconnectingSince).toBeNull();
  });
});

describe("WorkspaceSocket, frames", () => {
  it("answers a server ping with pong and sends nothing else", async () => {
    const { sockets } = await connected();
    sockets.latest().play({ type: "ping" });
    sockets.latest().play(frame("workspace_updated", { workspace_id: WS, entity_id: WS }));
    expect(sockets.latest().sentFrames).toEqual([{ type: "pong" }]);
  });

  it("reports an invalid_frame error and a frame that does not parse", async () => {
    const { sockets, options } = await connected();
    sockets.latest().play({ type: "error", code: "invalid_frame" });
    sockets.latest().play("{broken");
    expect(options.report).toHaveBeenCalledTimes(2);
  });

  it("passes events on, drops another workspace's, and reports unknown ones", async () => {
    const { sockets, options } = await connected();
    sockets.latest().play(frame("workspace_updated", { workspace_id: WS, entity_id: WS }));
    sockets
      .latest()
      .play(frame("workspace_updated", { workspace_id: OTHER_WS, entity_id: OTHER_WS }));
    sockets.latest().play({ event: "something_new", workspace_id: WS, entity_id: "x" });
    expect(options.onEvent).toHaveBeenCalledOnce();
    expect(options.onUnknown).toHaveBeenCalledWith("something_new");
  });

  it("shows a ui_toast for this person only", async () => {
    const { sockets, options } = await connected();
    const meta = {
      title: "Paid",
      body: null,
      kind: "billing_payment_succeeded",
      priority: "Low",
    } as const;
    sockets.latest().play(frame("ui_toast", { workspace_id: WS, entity_id: SOMEONE, meta }));
    sockets.latest().play(frame("ui_toast", { workspace_id: WS, entity_id: ME, meta }));
    expect(options.onToast).toHaveBeenCalledExactlyOnceWith(meta);
    expect(options.onEvent).not.toHaveBeenCalled();
  });
});

describe("WorkspaceSocket, kill events", () => {
  it.each([
    [
      "workspace_deleted",
      frame("workspace_deleted", { workspace_id: WS, entity_id: WS }),
      "workspace_deleted",
    ],
    [
      "member_left for me",
      frame("member_left", { workspace_id: WS, entity_id: ME }),
      "removed_from_workspace",
    ],
  ] as const)("%s closes without reconnecting and leaves", async (_name, event, notice) => {
    const { socket, sockets, options } = await connected();
    const live = sockets.latest();
    live.play(event);
    expect(live.clientClose).toEqual({ code: 1000, reason: undefined });
    expect(socket.status).toBe("stopped");
    expect(options.onKill).toHaveBeenCalledExactlyOnceWith(notice);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets.all).toHaveLength(1);
  });

  it("share_link_revoked ends a guest session only", async () => {
    const member = await connected();
    member.sockets
      .latest()
      .play(frame("share_link_revoked", { workspace_id: WS, entity_id: SOMEONE }));
    expect(member.options.onKill).not.toHaveBeenCalled();

    const guest = await connected({ guest: true, userId: null });
    guest.sockets
      .latest()
      .play(frame("share_link_revoked", { workspace_id: WS, entity_id: SOMEONE }));
    expect(guest.options.onKill).toHaveBeenCalledWith("share_link_revoked");
  });

  it("member_left for someone else is an ordinary event", async () => {
    const { socket, options, sockets } = await connected();
    sockets.latest().play(frame("member_left", { workspace_id: WS, entity_id: SOMEONE }));
    expect(socket.status).toBe("connected");
    expect(options.onEvent).toHaveBeenCalledOnce();
  });

  it("a kill event followed by the server's 4003 leaves once", async () => {
    const { sockets, options } = await connected();
    sockets.latest().play(frame("workspace_deleted", { workspace_id: WS, entity_id: WS }));
    // The console closed first, so the server's 4003 finds the socket already closed.
    expect(sockets.latest().readyState).toBe(3);
    expect(options.onKill).toHaveBeenCalledOnce();
  });
});

describe("acquireSocket and subscribe", () => {
  function acquire(queryClient = new QueryClient()) {
    const sockets = fakeSockets();
    const onKill = vi.fn();
    const handle = acquireSocket({
      workspaceId: WS,
      userId: ME,
      guest: false,
      queryClient,
      onKill,
      onToast: vi.fn(),
      socket: {
        connect: sockets.connect,
        refresh: async () => noContent(),
        random: () => 0.5,
        isBrowser: true,
      },
    });
    return { handle, sockets, onKill, queryClient };
  }

  it("shares one socket between subscribers and closes it on the last release", async () => {
    const first = acquire();
    const second = acquireSocket({
      workspaceId: WS,
      userId: ME,
      guest: false,
      queryClient: first.queryClient,
      socket: { isBrowser: true },
    });
    await settle();
    expect(second.socket).toBe(first.handle.socket);
    expect(first.sockets.all).toHaveLength(1);
    first.sockets.latest().open();

    first.handle.release();
    first.handle.release();
    expect(first.sockets.latest().readyState).toBe(1);
    second.release();
    expect(first.sockets.latest().clientClose).toEqual({ code: 1000, reason: undefined });
  });

  it("delivers to subscribers of the page's own scope, once per handler", async () => {
    const { handle, sockets } = acquire();
    await settle();
    sockets.latest().open();
    const handler = vi.fn();
    const offA = subscribe(
      "connection_lifecycle_changed",
      { workspaceId: WS, connectionId: CONN },
      handler
    );
    const offB = subscribe(
      "connection_lifecycle_changed",
      { workspaceId: WS, connectionId: CONN },
      handler
    );
    const lifecycle = (connection: string) =>
      frame("connection_lifecycle_changed", {
        workspace_id: WS,
        entity_id: connection,
        connection_id: connection,
        status: "active",
        lifecycle_state: "ready",
      });
    sockets.latest().play(lifecycle(CONN));
    sockets.latest().play(lifecycle(OTHER_CONN));
    expect(handler).toHaveBeenCalledOnce();
    offA();
    sockets.latest().play(lifecycle(CONN));
    expect(handler).toHaveBeenCalledTimes(2);
    offB();
    sockets.latest().play(lifecycle(CONN));
    expect(handler).toHaveBeenCalledTimes(2);
    handle.release();
  });

  it("debounces three events into one invalidation per key", async () => {
    const { handle, sockets, queryClient } = acquire();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    await settle();
    sockets.latest().open();
    for (let index = 0; index < 3; index++) {
      sockets.latest().play(frame("workspace_updated", { workspace_id: WS, entity_id: WS }));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(invalidate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(250);
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual([
      [WS, "workspace", "detail"],
      [WS, "workspace", "list"],
    ]);
    handle.release();
  });

  it("refetches the whole workspace for an unknown event", async () => {
    const { handle, sockets, queryClient } = acquire();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    await settle();
    sockets.latest().open();
    sockets.latest().play({ event: "something_new", workspace_id: WS, entity_id: "x" });
    await vi.advanceTimersByTimeAsync(250);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: [WS] });
    expect(handle.dispatcher.unknownCount).toBe(1);
    handle.release();
  });

  it("cancels pending invalidations and closes the socket on release", async () => {
    const { handle, sockets, queryClient } = acquire();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    await settle();
    sockets.latest().open();
    sockets.latest().play(frame("workspace_updated", { workspace_id: WS, entity_id: WS }));
    handle.release();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(invalidate).not.toHaveBeenCalled();
    expect(sockets.latest().readyState).toBe(3);
  });

  it("drops the socket on a kill so the next acquire opens a new one", async () => {
    const { handle, sockets, onKill } = acquire();
    await settle();
    sockets.latest().open();
    sockets.latest().play(frame("workspace_deleted", { workspace_id: WS, entity_id: WS }));
    expect(onKill).toHaveBeenCalledWith(WS, "workspace_deleted");
    handle.release();
    const again = acquire();
    expect(again.handle.socket).not.toBe(handle.socket);
    again.handle.release();
  });

  it("holds nothing on the server", () => {
    const sockets = fakeSockets();
    const a = acquireSocket({
      workspaceId: WS,
      userId: ME,
      guest: false,
      queryClient: new QueryClient(),
      socket: { connect: sockets.connect, isBrowser: false },
    });
    const b = acquireSocket({
      workspaceId: WS,
      userId: ME,
      guest: false,
      queryClient: new QueryClient(),
      socket: { connect: sockets.connect, isBrowser: false },
    });
    expect(a.socket).not.toBe(b.socket);
    expect(sockets.all).toHaveLength(0);
  });
});

// Phase 6 D7, D8: a page that patches its cache from frames reloads after a gap.
describe("WorkspaceSocket, reconnect signal", () => {
  it("says so when a socket opens again after a close, not on the first open", async () => {
    const onReconnect = vi.fn();
    const { sockets } = await connected({ onReconnect });
    expect(onReconnect).not.toHaveBeenCalled();
    sockets.latest().serverClose(1006);
    await vi.advanceTimersByTimeAsync(60_000);
    sockets.latest().open();
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });
});
