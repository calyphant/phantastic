import { describe, expect, it } from "vitest";
import { applyFailedEvent, legacyEvent } from "#lib/testing/api/fixtures/migrations.ts";
import { eventTypeLabel, historyEntry } from "./events.ts";

// Phase 6 task 34: a History line from either event shape, in the server's words only.

describe("History entries", () => {
  it("reads a type as words", () => {
    expect(eventTypeLabel("migration_apply_failed")).toBe("Migration apply failed");
  });

  it("summarises a log record with the server's message", () => {
    expect(historyEntry(applyFailedEvent)).toEqual({
      id: applyFailedEvent.id,
      type: "migration_apply_failed",
      at: applyFailedEvent.created_at,
      summary: 'column "note_205" of relation "orders" already exists',
      redacted: [],
    });
  });

  it("keeps a legacy record's recorded type and invents no summary", () => {
    expect(historyEntry(legacyEvent)).toMatchObject({ type: "migration_created", summary: null });
  });
});
