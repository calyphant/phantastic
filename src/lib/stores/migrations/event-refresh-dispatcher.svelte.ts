import type { PubSubWebSocketServerMessage, PubSubWorkspaceEventEnvelope } from "#lib/api/types.ts";
import { workspaceEvents } from "#lib/stores/workspace-events.svelte.ts";

/**
 * Refresh targets the migrations domain reacts to (surface map § 4.7.1).
 *
 * State modules subscribe to a target with a connection scope; the dispatcher
 * translates realtime events into fan-out to matching subscribers, subject to
 * the platform's 250 ms hydration-debounce mandate.
 */
export type MigrationRefreshTarget =
  | "timeline"
  | "timeline_row"
  | "apply_status"
  | "schema_epoch"
  | "detail"
  | "detail_conflict_tab"
  | "conflicts"
  | "series"
  | "series_active_filter"
  | "approval"
  | "approval_queue"
  | "apply_window"
  | "governance_policy"
  | "notification_outbox";

/** Why the dispatcher fired this refresh. */
export type MigrationRefreshCause = "event" | "reconnect" | "unknown_fallthrough";

export interface MigrationRefreshEvent {
  target: MigrationRefreshTarget;
  connectionId: string | null;
  migrationId: string | null;
  eventKind: string;
  cause: MigrationRefreshCause;
  raw: PubSubWorkspaceEventEnvelope | null;
}

export type MigrationRefreshHandler = (event: MigrationRefreshEvent) => void;

export interface MigrationRefreshRegistration {
  target: MigrationRefreshTarget;
  /** Connection scope. Events must match this connection or be dropped. */
  connectionId: string;
  /**
   * Optional migration scope. When set, `timeline_row`, `detail`, and
   * `detail_conflict_tab` fire only when the event names this migration.
   */
  migrationId?: string;
  handler: MigrationRefreshHandler;
}

interface DispatcherOptions {
  /** Registry to subscribe to. Injected in tests. */
  events?: {
    subscribeAll(handler: (msg: PubSubWebSocketServerMessage) => void): () => void;
  };
  /** Debounce window in ms — platform mandate is 250. */
  hydrationDebounceMs?: number;
  scheduler?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

export interface MigrationEventRefreshDispatcher {
  register(reg: MigrationRefreshRegistration): () => void;
  /** Fire a `reconnect`-cause refresh at every currently mounted registration. */
  hydrateAll(): void;
  dispose(): void;
}

// Event kind → refresh targets that get a NAMED dispatch. Every event with a
// connection_id also triggers `timeline` on top of these (surface map § 4.7.1
// baseline rule); this map lists only the ADDITIONAL targeted refreshes.
const EVENT_KIND_TARGETS: Readonly<Record<string, readonly MigrationRefreshTarget[]>> = {
  migration_applied: ["timeline_row", "apply_status", "schema_epoch", "detail"],
  migration_apply_failed: ["timeline_row", "apply_status", "detail"],
  migration_rolled_back: ["timeline_row", "schema_epoch", "detail"],
  migration_created: ["timeline"],
  migration_resolved: ["timeline_row", "conflicts", "detail_conflict_tab"],
  migration_deleted: ["timeline_row", "detail"],
  migration_superseded: ["timeline_row", "detail"],
  series_activated: ["series", "series_active_filter"],
  series_archived: ["series", "series_active_filter"],
  series_restored: ["series", "series_active_filter"],
  approval_request_created: ["approval", "approval_queue"],
  approval_request_reviewed: ["approval", "approval_queue"],
  approval_request_cancelled: ["approval", "approval_queue"],
  apply_window_created: ["apply_window"],
  apply_window_updated: ["apply_window"],
  apply_window_deleted: ["apply_window"],
  governance_policy_changed: ["governance_policy"],
  notification_outbox_changed: ["notification_outbox"],
};

function readString(envelope: PubSubWorkspaceEventEnvelope, key: string): string | null {
  const value = envelope[key];
  return typeof value === "string" ? value : null;
}

const defaultScheduler = {
  setTimeout: (fn: () => void, ms: number) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle: unknown) =>
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Realtime event → refresh dispatcher for the migrations domain (§ 4.7.1).
 *
 * Subscribes ONCE to `workspaceEvents.subscribeAll` — never opens a second socket.
 * For every event, computes the target set (named-kind targets ∪ baseline timeline
 * when a connection_id is present; unknown kinds with a migration_id fall through
 * to `timeline_row`). Each registration's handler is invoked at most once per
 * debounce window (250 ms) with the most recent matching event.
 *
 * Reconnection: the layout's WS wrapper calls `hydrateAll()` after reconnect;
 * every mounted registration receives a synthetic `reconnect`-cause refresh so
 * missed events during the outage cannot leave state stale.
 */
export function createMigrationEventRefreshDispatcher(
  options: DispatcherOptions = {}
): MigrationEventRefreshDispatcher {
  const events = options.events ?? workspaceEvents;
  const hydrationDebounceMs = options.hydrationDebounceMs ?? 250;
  const scheduler = options.scheduler ?? defaultScheduler;

  interface Entry {
    id: number;
    registration: MigrationRefreshRegistration;
    pendingTimer: unknown | null;
    pendingEvent: MigrationRefreshEvent | null;
  }

  // Internal registry — subscribers get notified through their registered
  // handler; the map itself is never observed reactively.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const entries = new Map<number, Entry>();
  let nextId = 1;
  let disposed = false;

  function flush(entry: Entry): void {
    const event = entry.pendingEvent;
    entry.pendingTimer = null;
    entry.pendingEvent = null;
    if (event === null) return;
    entry.registration.handler(event);
  }

  function enqueue(entry: Entry, event: MigrationRefreshEvent): void {
    // Coalesce: keep the most recent event; the handler runs once per window.
    entry.pendingEvent = event;
    if (entry.pendingTimer !== null) return;
    entry.pendingTimer = scheduler.setTimeout(() => flush(entry), hydrationDebounceMs);
  }

  function matches(entry: Entry, connectionId: string | null, migrationId: string | null): boolean {
    const reg = entry.registration;
    if (connectionId !== null && reg.connectionId !== connectionId) return false;
    // Row/detail targets scoped to a specific migration only fire when the event names it.
    const migrationScoped: MigrationRefreshTarget[] = [
      "timeline_row",
      "detail",
      "detail_conflict_tab",
      "approval",
    ];
    if (reg.migrationId && migrationScoped.includes(reg.target)) {
      if (migrationId === null || reg.migrationId !== migrationId) return false;
    }
    return true;
  }

  function dispatchToTargets(
    targets: Iterable<MigrationRefreshTarget>,
    envelope: PubSubWorkspaceEventEnvelope | null,
    connectionId: string | null,
    migrationId: string | null,
    cause: MigrationRefreshCause,
    eventKind: string
  ): void {
    // Local membership check — no reactive consumers.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const targetSet = new Set(targets);
    for (const entry of entries.values()) {
      if (!targetSet.has(entry.registration.target)) continue;
      if (!matches(entry, connectionId, migrationId)) continue;
      enqueue(entry, {
        target: entry.registration.target,
        connectionId,
        migrationId,
        eventKind,
        cause,
        raw: envelope,
      });
    }
  }

  function handleEnvelope(message: PubSubWebSocketServerMessage): void {
    if (!("event" in message)) return;
    const envelope = message as PubSubWorkspaceEventEnvelope;
    const connectionId = readString(envelope, "connection_id");
    const migrationId = readString(envelope, "migration_id");

    const namedTargets = EVENT_KIND_TARGETS[envelope.event];
    const isKnown = namedTargets !== undefined;

    // Baseline: any event with a matching connection_id triggers timeline refresh
    // for the connection-scoped subscribers (§ 4.7.1). We include `timeline` in the
    // set whenever connection_id is present, on top of any named-kind targets.
    // Local aggregate of targets for this event — never surfaced reactively.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const targets = new Set<MigrationRefreshTarget>();
    if (connectionId !== null) targets.add("timeline");
    if (namedTargets) for (const t of namedTargets) targets.add(t);

    // Fall-through: unknown event kind that names a migration invalidates the row.
    let cause: MigrationRefreshCause = "event";
    if (!isKnown && migrationId !== null) {
      targets.add("timeline_row");
      cause = "unknown_fallthrough";
    }

    if (targets.size === 0) return;
    dispatchToTargets(targets, envelope, connectionId, migrationId, cause, envelope.event);
  }

  const unsubscribe = events.subscribeAll(handleEnvelope);

  function register(registration: MigrationRefreshRegistration): () => void {
    if (disposed) return () => {};
    const id = nextId++;
    const entry: Entry = { id, registration, pendingTimer: null, pendingEvent: null };
    entries.set(id, entry);
    return () => {
      const found = entries.get(id);
      if (!found) return;
      if (found.pendingTimer !== null) scheduler.clearTimeout(found.pendingTimer);
      entries.delete(id);
    };
  }

  function hydrateAll(): void {
    if (disposed) return;
    for (const entry of entries.values()) {
      enqueue(entry, {
        target: entry.registration.target,
        connectionId: entry.registration.connectionId,
        migrationId: entry.registration.migrationId ?? null,
        eventKind: "reconnect",
        cause: "reconnect",
        raw: null,
      });
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    for (const entry of entries.values()) {
      if (entry.pendingTimer !== null) scheduler.clearTimeout(entry.pendingTimer);
    }
    entries.clear();
  }

  return { register, hydrateAll, dispose };
}
