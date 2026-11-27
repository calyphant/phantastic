import { browser } from "$app/env";
import {
  browserClient,
  claimLock,
  releaseLock,
  renewLock,
  tableRefusal,
  workspace,
  type LockHolder,
  type RowAddress,
  type TableRef,
  type TableRefusal,
} from "#lib/api/index.ts";

// A row's edit lock (Phase 4 D11, D12). Claiming answers `200` only when the caller holds it;
// another member's hold is `409 ROW_LOCKED` with who and how long. While held, the lock is renewed
// every 15 seconds and once more when the tab is shown again; it expires 30 seconds after the
// renewals stop. It is released on save, cancel, moving to another row, leaving the page and
// `pagehide` (a `keepalive` request). A release that fails is not retried: the lock expires by
// itself. Nothing here runs on the server, and every timer and listener goes on teardown (C19).

export const HEARTBEAT_MS = 15_000;

export type LockState =
  | { kind: "none" }
  | { kind: "claiming" }
  /** Held; `presenceOff` when Redis is down and others cannot see the hold (D12). */
  | { kind: "held"; presenceOff: boolean }
  /** A renew said the hold lapsed; the edit stays, `row_version` still protects the save. */
  | { kind: "lapsed" }
  | { kind: "held_by_other"; holder: LockHolder | null; ttl: number | null }
  | { kind: "failed"; refusal: TableRefusal };

/**
 * What `claim` answers: the lock's state, or `superseded` when a later claim, a release or the
 * page closing came first. A superseded claim never edits the row, whatever the server said.
 */
export type ClaimResult = LockState | { kind: "superseded" };

interface Held {
  address: RowAddress;
  /** The claim's `pk_value`: the server's lock key, what renew and release send. */
  pkValue: string;
}

export function createRowLock(input: () => { workspaceId: string; ref: TableRef }) {
  let state = $state<LockState>({ kind: "none" });
  let held: Held | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  /** Bumped on every claim and release, so an old answer never lands on a new claim. */
  let generation = 0;

  const client = () => browserClient(workspace(input().workspaceId));

  function stopHeartbeat() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  async function renew() {
    const current = held;
    if (!current) return;
    const mine = generation;
    try {
      const answer = await renewLock(client(), input().ref, current.address, current.pkValue);
      if (mine !== generation) return;
      if (!answer.renewed) {
        state = { kind: "lapsed" };
        stopHeartbeat();
      }
    } catch {
      // A failed renew leaves the hold to lapse on its own; the next beat tries again, and the
      // save is still checked against `row_version`.
    }
  }

  function onVisible() {
    if (document.visibilityState === "visible") void renew();
  }

  function onPageHide() {
    const current = held;
    if (!current) return;
    held = null;
    stopHeartbeat();
    void releaseLock(client(), input().ref, current.address, current.pkValue, {
      keepalive: true,
    }).catch(() => {});
  }

  function listen(on: boolean) {
    if (!browser) return;
    const method = on ? "addEventListener" : "removeEventListener";
    document[method]("visibilitychange", onVisible);
    window[method]("pagehide", onPageHide);
  }

  async function claim(address: RowAddress): Promise<ClaimResult> {
    await release();
    const mine = ++generation;
    state = { kind: "claiming" };
    try {
      const answer = await claimLock(client(), input().ref, address);
      if (mine !== generation) {
        // The server gave us a hold nobody here will renew or release: other members would see
        // the row as being edited for 30 seconds. Hand it back now (D12).
        void releaseLock(client(), input().ref, address, answer.pk_value).catch(() => {});
        return { kind: "superseded" };
      }
      held = { address, pkValue: answer.pk_value };
      state = { kind: "held", presenceOff: !answer.redis_available };
      if (browser) {
        timer = setInterval(() => void renew(), HEARTBEAT_MS);
        listen(true);
      }
    } catch (error) {
      if (mine !== generation) return { kind: "superseded" };
      const refusal = tableRefusal(error);
      state =
        refusal.kind === "row_locked"
          ? { kind: "held_by_other", holder: refusal.holder, ttl: refusal.ttl }
          : { kind: "failed", refusal };
    }
    return state;
  }

  async function release(options: { keepalive?: boolean } = {}): Promise<void> {
    generation += 1;
    stopHeartbeat();
    listen(false);
    const current = held;
    held = null;
    state = { kind: "none" };
    if (!current) return;
    try {
      await releaseLock(client(), input().ref, current.address, current.pkValue, options);
    } catch {
      // Not retried, `503` included: the lock expires within 30 seconds (D12).
    }
  }

  $effect(() => () => {
    void release();
  });

  return {
    get state() {
      return state;
    },
    /** Whether this tab holds the row, lapsed or not: editing goes on either way (D12). */
    get editing() {
      return state.kind === "held" || state.kind === "lapsed";
    },
    claim,
    release,
    /** For a spec: run one heartbeat now. */
    renew,
  };
}

export type RowLock = ReturnType<typeof createRowLock>;
