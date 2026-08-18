import { describe, it, expect, vi } from "vitest";
import type {
  PubSubWebSocketServerMessage,
  PubSubWorkspaceEventEnvelope,
} from "$lib/api/types";
import {
  createMigrationEventRefreshDispatcher,
  type MigrationRefreshEvent,
  type MigrationRefreshTarget,
} from "./event-refresh-dispatcher.svelte";

function createFakeEvents() {
  const subscribers = new Set<(msg: PubSubWebSocketServerMessage) => void>();
  return {
    events: {
      subscribeAll(handler: (msg: PubSubWebSocketServerMessage) => void) {
        subscribers.add(handler);
        return () => {
          subscribers.delete(handler);
        };
      },
    },
    emit(envelope: Omit<PubSubWorkspaceEventEnvelope, "workspace_id" | "entity_id" | "role"> &
      Partial<Pick<PubSubWorkspaceEventEnvelope, "workspace_id" | "entity_id" | "role">>) {
      const message: PubSubWorkspaceEventEnvelope = {
        workspace_id: "ws-1",
        entity_id: null,
        role: null,
        ...envelope,
      };
      for (const handler of subscribers) handler(message);
    },
    subscriberCount: () => subscribers.size,
  };
}

// Same fake scheduler shape used by apply-status-poller tests.
function createFakeScheduler() {
  interface Entry { id: number; dueAt: number; fn: () => void; }
  let now = 0;
  let nextId = 1;
  let queue: Entry[] = [];
  return {
    scheduler: {
      setTimeout(fn: () => void, ms: number) {
        const entry = { id: nextId++, dueAt: now + ms, fn };
        queue.push(entry);
        return entry.id;
      },
      clearTimeout(handle: unknown) {
        queue = queue.filter((entry) => entry.id !== handle);
      },
    },
    advance(ms: number) {
      const target = now + ms;
      while (true) {
        const next = queue.filter((e) => e.dueAt <= target).sort((a, b) => a.dueAt - b.dueAt)[0];
        if (!next) break;
        queue = queue.filter((e) => e.id !== next.id);
        now = next.dueAt;
        next.fn();
      }
      now = target;
    },
    pending: () => queue.length,
  };
}

function record() {
  const calls: MigrationRefreshEvent[] = [];
  const handler = vi.fn((event: MigrationRefreshEvent) => {
    calls.push(event);
  });
  return { calls, handler };
}

describe("createMigrationEventRefreshDispatcher", () => {
  it("dispatches known-kind targets to matching registrations after the debounce window", () => {
    const { events, emit } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const timeline = record();
    const applyStatus = record();
    const schemaEpoch = record();

    dispatcher.register({ target: "timeline", connectionId: "conn-1", handler: timeline.handler });
    dispatcher.register({ target: "apply_status", connectionId: "conn-1", handler: applyStatus.handler });
    dispatcher.register({ target: "schema_epoch", connectionId: "conn-1", handler: schemaEpoch.handler });

    emit({ event: "migration_applied", connection_id: "conn-1", migration_id: "m-1" });

    // Before the debounce window elapses, nothing fires.
    expect(timeline.calls).toHaveLength(0);
    advance(250);
    expect(timeline.calls).toHaveLength(1);
    expect(applyStatus.calls).toHaveLength(1);
    expect(schemaEpoch.calls).toHaveLength(1);
    expect(timeline.calls[0]).toMatchObject({
      target: "timeline",
      connectionId: "conn-1",
      migrationId: "m-1",
      eventKind: "migration_applied",
      cause: "event",
    });
  });

  it("falls through unknown event kinds with a migration_id to timeline_row", () => {
    const { events, emit } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const timelineRow = record();
    dispatcher.register({
      target: "timeline_row",
      connectionId: "conn-1",
      migrationId: "m-9",
      handler: timelineRow.handler,
    });

    emit({ event: "some_future_backend_event", connection_id: "conn-1", migration_id: "m-9" });
    advance(250);

    expect(timelineRow.calls).toHaveLength(1);
    expect(timelineRow.calls[0]).toMatchObject({
      target: "timeline_row",
      connectionId: "conn-1",
      migrationId: "m-9",
      eventKind: "some_future_backend_event",
      cause: "unknown_fallthrough",
    });
  });

  it("filters by connection scope — mismatched events do not fire", () => {
    const { events, emit } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const conn1 = record();
    const conn2 = record();
    dispatcher.register({ target: "timeline", connectionId: "conn-1", handler: conn1.handler });
    dispatcher.register({ target: "timeline", connectionId: "conn-2", handler: conn2.handler });

    emit({ event: "migration_created", connection_id: "conn-1" });
    advance(250);

    expect(conn1.calls).toHaveLength(1);
    expect(conn2.calls).toHaveLength(0);
  });

  it("filters migration-scoped targets by migrationId", () => {
    const { events, emit } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const rowA = record();
    const rowB = record();
    dispatcher.register({
      target: "timeline_row",
      connectionId: "conn-1",
      migrationId: "m-A",
      handler: rowA.handler,
    });
    dispatcher.register({
      target: "timeline_row",
      connectionId: "conn-1",
      migrationId: "m-B",
      handler: rowB.handler,
    });

    emit({ event: "migration_applied", connection_id: "conn-1", migration_id: "m-A" });
    advance(250);

    expect(rowA.calls).toHaveLength(1);
    expect(rowB.calls).toHaveLength(0);
  });

  it("coalesces bursts of events into one handler call per debounce window", () => {
    const { events, emit } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const timeline = record();
    dispatcher.register({ target: "timeline", connectionId: "conn-1", handler: timeline.handler });

    emit({ event: "migration_created", connection_id: "conn-1" });
    emit({ event: "migration_created", connection_id: "conn-1" });
    emit({ event: "migration_created", connection_id: "conn-1" });
    advance(250);

    expect(timeline.calls).toHaveLength(1);
  });

  it("hydrateAll fires a reconnect-cause refresh at every mounted registration", () => {
    const { events } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const timeline = record();
    const detail = record();
    dispatcher.register({ target: "timeline", connectionId: "conn-1", handler: timeline.handler });
    dispatcher.register({
      target: "detail",
      connectionId: "conn-1",
      migrationId: "m-1",
      handler: detail.handler,
    });

    dispatcher.hydrateAll();
    advance(250);

    expect(timeline.calls).toHaveLength(1);
    expect(detail.calls).toHaveLength(1);
    expect(timeline.calls[0].cause).toBe("reconnect");
    expect(detail.calls[0]).toMatchObject({
      cause: "reconnect",
      eventKind: "reconnect",
      migrationId: "m-1",
    });
  });

  it("unregister removes a subscription and cancels any pending debounce", () => {
    const { events, emit } = createFakeEvents();
    const { scheduler, advance, pending } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const timeline = record();
    const unregister = dispatcher.register({
      target: "timeline",
      connectionId: "conn-1",
      handler: timeline.handler,
    });

    emit({ event: "migration_created", connection_id: "conn-1" });
    expect(pending()).toBe(1);
    unregister();
    expect(pending()).toBe(0);

    advance(250);
    expect(timeline.calls).toHaveLength(0);
  });

  it("dispose unsubscribes from workspaceEvents and drops all registrations", () => {
    const { events, emit, subscriberCount } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const timeline = record();
    dispatcher.register({ target: "timeline", connectionId: "conn-1", handler: timeline.handler });
    expect(subscriberCount()).toBe(1);

    dispatcher.dispose();
    expect(subscriberCount()).toBe(0);

    emit({ event: "migration_created", connection_id: "conn-1" });
    advance(250);
    expect(timeline.calls).toHaveLength(0);
  });

  it("named-kind events also feed the baseline `timeline` target for the connection", () => {
    // A registration for `apply_status` is scoped to conn-1; a `timeline` sibling
    // for the same connection must also fire on migration_applied per § 4.7.1's
    // baseline rule (every event with matching connection_id → timeline).
    const { events, emit } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const timeline = record();
    const applyStatus = record();
    dispatcher.register({ target: "timeline", connectionId: "conn-1", handler: timeline.handler });
    dispatcher.register({ target: "apply_status", connectionId: "conn-1", handler: applyStatus.handler });

    emit({ event: "migration_applied", connection_id: "conn-1", migration_id: "m-1" });
    advance(250);

    expect(timeline.calls).toHaveLength(1);
    expect(applyStatus.calls).toHaveLength(1);
  });

  it("ignores events without a connection_id and no known-kind target set", () => {
    const { events, emit } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const timeline = record();
    dispatcher.register({ target: "timeline", connectionId: "conn-1", handler: timeline.handler });

    emit({ event: "row_lock_claimed" }); // no connection_id present in payload
    advance(250);

    expect(timeline.calls).toHaveLength(0);
  });

  it("routes covered target sets — sample coverage for the § 4.7.1 matrix", () => {
    const { events, emit } = createFakeEvents();
    const { scheduler, advance } = createFakeScheduler();
    const dispatcher = createMigrationEventRefreshDispatcher({ events, scheduler });

    const fire = (target: MigrationRefreshTarget, migrationId?: string) => {
      const r = record();
      dispatcher.register({ target, connectionId: "c", migrationId, handler: r.handler });
      return r;
    };

    const conflicts = fire("conflicts");
    const detailConflictTab = fire("detail_conflict_tab", "m-1");
    const series = fire("series");
    const seriesFilter = fire("series_active_filter");
    const approval = fire("approval", "m-1");
    const approvalQueue = fire("approval_queue");
    const applyWindow = fire("apply_window");
    const governance = fire("governance_policy");
    const outbox = fire("notification_outbox");

    emit({ event: "migration_resolved", connection_id: "c", migration_id: "m-1" });
    emit({ event: "series_activated", connection_id: "c" });
    emit({ event: "approval_request_created", connection_id: "c", migration_id: "m-1" });
    emit({ event: "apply_window_updated", connection_id: "c" });
    emit({ event: "governance_policy_changed", connection_id: "c" });
    emit({ event: "notification_outbox_changed", connection_id: "c" });
    advance(250);

    expect(conflicts.calls).toHaveLength(1);
    expect(detailConflictTab.calls).toHaveLength(1);
    expect(series.calls).toHaveLength(1);
    expect(seriesFilter.calls).toHaveLength(1);
    expect(approval.calls).toHaveLength(1);
    expect(approvalQueue.calls).toHaveLength(1);
    expect(applyWindow.calls).toHaveLength(1);
    expect(governance.calls).toHaveLength(1);
    expect(outbox.calls).toHaveLength(1);
  });
});
