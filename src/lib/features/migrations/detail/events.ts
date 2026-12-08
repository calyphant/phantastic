import type { MigrationEventListResponse } from "#lib/api/index.ts";

// How a governance event reads in a migration's History (Phase 6 task 34). The Activity section
// (6.10) words each event type; until then a type reads as its own name made readable, and the
// summary is the server's `message`, `reason` or `comment` from the payload when it sent one.
// Nothing is invented: an event with none of them shows its type and time only.

type GovernanceEvent = MigrationEventListResponse["items"][number];

/** One History line, whichever of the two event shapes the log returned. */
export interface HistoryEntry {
  id: string;
  type: string;
  at: string;
  summary: string | null;
  redacted: readonly string[];
}

/** `migration_apply_failed` reads "Migration apply failed". */
export function eventTypeLabel(type: string): string {
  const words = type.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function summaryOf(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const record = payload as Record<string, unknown>;
  for (const key of ["message", "reason", "comment"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) return value;
  }
  return null;
}

/**
 * Most events are log records (`event_type`, `created_at`, `payload`); an access change is listed
 * in its socket shape (`event`, `emitted_at`, `data`). A legacy record keeps its original type in
 * `recorded_event_type`.
 */
export function historyEntry(event: GovernanceEvent): HistoryEntry {
  if ("event_type" in event) {
    return {
      id: event.id,
      type:
        event.event_type === "legacy_unclassified" ? event.recorded_event_type : event.event_type,
      at: event.created_at,
      summary: summaryOf(event.payload),
      redacted: event.redacted_fields,
    };
  }
  return {
    id: event.event_id,
    type: event.event,
    at: event.emitted_at,
    summary: summaryOf(event.data),
    redacted: [],
  };
}
