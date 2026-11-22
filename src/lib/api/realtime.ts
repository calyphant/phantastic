import {
  zServerErrorFrame,
  zServerPingFrame,
  zServerPongFrame,
  zWorkspaceEvent,
} from "./generated/zod.gen";
import type {
  ServerErrorFrame,
  ServerPingFrame,
  ServerPongFrame,
  UiToastMeta,
  WorkspaceClientFrame,
  WorkspaceEvent,
} from "./generated/types.gen";

export type { UiToastMeta, WorkspaceClientFrame, WorkspaceEvent };

/** The name of one domain event, such as `schema_changed`. */
export type WorkspaceEventName = WorkspaceEvent["event"];

/** What one frame from the workspace socket turned out to be (`sse-pubsub-websocket.md`). */
export type ParsedServerMessage =
  | { kind: "event"; event: WorkspaceEvent }
  | { kind: "control"; frame: ServerPingFrame | ServerPongFrame | ServerErrorFrame }
  /** A domain event newer than this build. The doc asks for a refetch, never a failure. */
  | { kind: "unknown"; event: string }
  /** Not JSON, not an object, or a known frame that does not match its schema. */
  | { kind: "invalid" };

const KNOWN_EVENTS: ReadonlySet<string> = new Set(
  zWorkspaceEvent.options.map((option) => option.shape.event.unwrap().value)
);

const CONTROL = { ping: zServerPingFrame, pong: zServerPongFrame, error: zServerErrorFrame };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Parse one frame leniently, as the doc's typed contract asks: unknown fields are stripped by the
 * generated schemas, and an unknown `event` is reported as `unknown` so a newer server never breaks
 * an older console. Nothing here is hand-written: every shape is generated (C2).
 */
export function parseServerMessage(raw: unknown): ParsedServerMessage {
  if (typeof raw !== "string") return { kind: "invalid" };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: "invalid" };
  }
  if (!isRecord(value)) return { kind: "invalid" };

  // Governance events carry `type: "governance_event"` too, so `event` is checked first.
  if (typeof value.event === "string") {
    if (!KNOWN_EVENTS.has(value.event)) return { kind: "unknown", event: value.event };
    const parsed = zWorkspaceEvent.safeParse(value);
    return parsed.success ? { kind: "event", event: parsed.data } : { kind: "invalid" };
  }

  const schema = typeof value.type === "string" && CONTROL[value.type as keyof typeof CONTROL];
  if (!schema) return { kind: "invalid" };
  const parsed = schema.safeParse(value);
  return parsed.success ? { kind: "control", frame: parsed.data } : { kind: "invalid" };
}

/** The one frame the client sends: the answer to a server heartbeat. */
export const PONG: WorkspaceClientFrame = { type: "pong" };
