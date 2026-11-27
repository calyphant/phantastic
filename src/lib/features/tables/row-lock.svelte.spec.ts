import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "vitest-browser-svelte";
import type { RowAddress } from "#lib/api/index.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { CONNECTION_ID, otherHolder } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { HEARTBEAT_MS, type RowLock } from "./row-lock.svelte.ts";
import Probe from "./row-lock.probe.svelte";

// Phase 4 tasks 44 and 47 (D11, D12): the row lock's states, its heartbeat and its teardown.

const WS = workspaces.owner.id;
const tableRef = { connectionId: CONNECTION_ID, schema: "public", table: "users" };
const path: RowAddress = { kind: "path", pkColumn: "id", pkValue: "1" };
const body: RowAddress = { kind: "body", pk: { order_id: "10", sku: "A/1" } };

interface Calls {
  claim: number;
  renew: number;
  release: number;
  /** Releases through the path route only: a body-route release left in flight by an earlier
   * test (the `pagehide` one) can land during a later one and must not count there. */
  releasePath: number;
  keepalive: boolean[];
}

function serve(
  options: {
    claim?: () => Response | object;
    renew?: () => Response | object;
    release?: () => Response | object;
  } = {}
): Calls {
  const calls: Calls = { claim: 0, renew: 0, release: 0, releasePath: 0, keepalive: [] };
  const claimAnswer = () =>
    options.claim?.() ?? {
      conflict: false,
      lock_key: "k",
      pk_value: "1",
      redis_available: true,
      ttl: 30,
    };
  worker.use(
    sessionFresh(),
    handle(op.claimRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPost, () => {
      calls.claim += 1;
      return claimAnswer() as never;
    }),
    handle(op.claimRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPost, () => {
      calls.claim += 1;
      return { ...(claimAnswer() as object), pk_value: '["10", "A/1"]' } as never;
    }),
    ...[
      op.renewRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPut,
      op.renewRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPut,
    ].map((route) =>
      handle(route, () => {
        calls.renew += 1;
        return (options.renew?.() ?? { renewed: true }) as never;
      })
    ),
    ...[
      op.releaseRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockDelete,
      op.releaseRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockDelete,
    ].map((route) =>
      handle(route, ({ request }) => {
        calls.release += 1;
        if (
          route === op.releaseRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockDelete
        ) {
          calls.releasePath += 1;
        }
        calls.keepalive.push(request.keepalive);
        return (options.release?.() ?? { released: true }) as never;
      })
    )
  );
  return calls;
}

async function mount() {
  let lock!: RowLock;
  const screen = await render(Probe, {
    workspaceId: WS,
    tableRef,
    onready: (l: RowLock) => (lock = l),
  });
  return { lock: () => lock, screen };
}

// Each test's lock is released here, at its own end: left to the next test's start, its release
// would be counted there (and the order of tests would decide the counts).
afterEach(async () => {
  vi.useRealTimers();
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 100));
});

describe("createRowLock", () => {
  it("holds the row, renews every 15 seconds and on showing the tab, and releases", async () => {
    const calls = serve();
    const { lock } = await mount();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    expect(await lock().claim(path)).toEqual({ kind: "held", presenceOff: false });
    vi.advanceTimersByTime(HEARTBEAT_MS);
    await expect.poll(() => calls.renew).toBe(1);
    vi.advanceTimersByTime(HEARTBEAT_MS);
    await expect.poll(() => calls.renew).toBe(2);
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => calls.renew).toBe(3);
    await lock().release();
    expect(calls.release).toBe(1);
    expect(lock().state).toEqual({ kind: "none" });
    vi.advanceTimersByTime(HEARTBEAT_MS * 3);
    expect(calls.renew).toBe(3);
  });

  it("says others cannot see the hold when Redis is down, and keeps editing", async () => {
    serve({
      claim: () => ({
        conflict: false,
        lock_key: "k",
        pk_value: "1",
        redis_available: false,
        ttl: 30,
      }),
    });
    const { lock } = await mount();
    expect(await lock().claim(path)).toEqual({ kind: "held", presenceOff: true });
    expect(lock().editing).toBe(true);
    await lock().release();
  });

  it("marks the hold lapsed when a renew is not granted, and keeps the edit", async () => {
    serve({ renew: () => ({ renewed: false }) });
    const { lock } = await mount();
    await lock().claim(path);
    await lock().renew();
    expect(lock().state).toEqual({ kind: "lapsed" });
    expect(lock().editing).toBe(true);
    await lock().release();
  });

  it("names another member's hold with the seconds left (409 ROW_LOCKED)", async () => {
    const { ttl: _t, pk_value: _p, ...holder } = otherHolder;
    void _t;
    void _p;
    serve({
      claim: () =>
        HttpResponse.json(
          {
            code: "ROW_LOCKED",
            error: "locked",
            detail: { code: "ROW_LOCKED", message: "m", holder, ttl: 21 },
          },
          { status: 409 }
        ),
    });
    const { lock } = await mount();
    expect(await lock().claim(path)).toEqual({ kind: "held_by_other", holder, ttl: 21 });
    expect(lock().editing).toBe(false);
  });

  it("fails with the rate limit at the cap (429)", async () => {
    serve({ claim: () => problem(429, { code: "RATE_LIMITED" }, { retryAfter: 5 }) });
    const { lock } = await mount();
    expect(await lock().claim(path)).toEqual({
      kind: "failed",
      refusal: { kind: "rate_limited", retryAfter: 5 },
    });
  });

  it("does not retry a release that answers 503", async () => {
    const calls = serve({ release: () => new HttpResponse(null, { status: 503 }) });
    const { lock } = await mount();
    await lock().claim(path);
    await lock().release();
    expect(calls.release).toBe(1);
    expect(lock().state).toEqual({ kind: "none" });
  });

  it("renews and releases a composite key with the claim's pk_value, and lets go on pagehide", async () => {
    let renewBody: unknown = null;
    const calls = serve();
    worker.use(
      http.put("*/rows/lock", async ({ request }) => {
        renewBody = await request.json();
        return HttpResponse.json({ renewed: true });
      })
    );
    const { lock } = await mount();
    // The handler is called directly: a synthetic `pagehide` on `window` would also reach msw's
    // own listener and stop the mock worker for every later test. The `keepalive` flag the
    // release carries is checked at the API layer (`tables.spec.ts`), since Chromium does not
    // hand a keepalive request to a service worker at all.
    const added = vi.spyOn(window, "addEventListener");
    await lock().claim(body);
    const onPageHide = added.mock.calls.find(([type]) => String(type) === "pagehide")?.[1] as
      (() => void) | undefined;
    added.mockRestore();
    expect(onPageHide).toBeTypeOf("function");
    await lock().renew();
    expect(renewBody).toEqual({ pk_value: '["10", "A/1"]' });
    const before = calls.renew;
    onPageHide?.();
    await lock().renew();
    expect(calls.renew).toBe(before);
    // The pagehide release is in flight outside msw; nothing is left held here.
    expect(lock().state.kind).toBe("held");
    await lock().release();
  });

  it("leaves no timer or listener after it is destroyed", async () => {
    const calls = serve();
    const { lock, screen } = await mount();
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await lock().claim(path);
    const onPageHide = added.mock.calls.find(([type]) => String(type) === "pagehide")?.[1];
    screen.unmount();
    await expect.poll(() => calls.releasePath).toBe(1);
    expect(
      removed.mock.calls.some(([type, fn]) => String(type) === "pagehide" && fn === onPageHide)
    ).toBe(true);
    added.mockRestore();
    removed.mockRestore();
    vi.advanceTimersByTime(HEARTBEAT_MS * 4);
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls.renew).toBe(0);
    expect(calls.releasePath).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("hands back a hold whose claim a later claim overtook, and does not edit with it", async () => {
    let first = true;
    const calls = serve({
      claim: () => {
        const answer = { conflict: false, lock_key: "k", pk_value: "1", redis_available: true };
        if (!first) return { ...answer, pk_value: "2", ttl: 30 };
        first = false;
        // The first claim answers after the second one was sent.
        return new Promise((resolve) => setTimeout(() => resolve({ ...answer, ttl: 30 }), 200));
      },
    });
    const { lock } = await mount();
    const overtaken = lock().claim(path);
    await expect.poll(() => calls.claim).toBe(1);
    const later = lock().claim({ kind: "path", pkColumn: "id", pkValue: "2" });
    expect(await later).toEqual({ kind: "held", presenceOff: false });
    expect(await overtaken).toEqual({ kind: "superseded" });
    // The overtaken hold is released; the later one is still held.
    await expect.poll(() => calls.releasePath).toBe(1);
    expect(lock().state.kind).toBe("held");
    await lock().release();
  });
});
