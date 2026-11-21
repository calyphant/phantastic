import { describe, expect, it } from "vitest";
import { frame } from "#lib/testing/api/handlers.ts";
import { parseServerMessage } from "./realtime";

const WS = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
const CONN = "44444444-4444-4444-8444-444444444444";

describe("parseServerMessage", () => {
  it("parses a known event and drops a field the build does not know", () => {
    const raw = JSON.stringify({
      ...frame("workspace_updated", { workspace_id: WS, entity_id: WS }),
      added_later: true,
    });
    const parsed = parseServerMessage(raw);
    expect(parsed).toEqual({
      kind: "event",
      event: {
        event: "workspace_updated",
        workspace_id: WS,
        entity_id: WS,
        emitted_at: "2026-01-01T00:00:00Z",
      },
    });
  });

  it("reports an event newer than the build as unknown, not as a failure", () => {
    const raw = JSON.stringify({ event: "table_renamed", workspace_id: WS, entity_id: "x" });
    expect(parseServerMessage(raw)).toEqual({ kind: "unknown", event: "table_renamed" });
  });

  it("reads a governance event by its event name, not its type", () => {
    const raw = JSON.stringify({
      type: "governance_event",
      event: "migration_approval_approved",
      event_id: "11111111-1111-4111-8111-111111111111",
      entity_id: "11111111-1111-4111-8111-111111111111",
      workspace_id: WS,
      connection_id: CONN,
      migration_id: null,
      actor_id: null,
      data: { approval_request_id: "22222222-2222-4222-8222-222222222222", decision: "approved" },
      emitted_at: "2026-01-01T00:00:00Z",
    });
    expect(parseServerMessage(raw)).toMatchObject({
      kind: "event",
      event: { event: "migration_approval_approved", type: "governance_event" },
    });
  });

  it.each([
    ['{"type":"ping"}', { type: "ping" }],
    ['{"type":"pong"}', { type: "pong" }],
    ['{"type":"error","code":"invalid_frame"}', { type: "error", code: "invalid_frame" }],
  ])("parses the control frame %s", (raw, frameValue) => {
    expect(parseServerMessage(raw)).toEqual({ kind: "control", frame: frameValue });
  });

  it.each([
    ["malformed JSON", "{not json"],
    ["a JSON array", "[1, 2]"],
    ["a bare string", '"ping"'],
    ["an unknown control type", '{"type":"hello"}'],
    ["a known event missing its fields", '{"event":"workspace_updated"}'],
    ["a binary frame", new ArrayBuffer(4)],
  ])("rejects %s", (_name, raw) => {
    expect(parseServerMessage(raw)).toEqual({ kind: "invalid" });
  });
});
