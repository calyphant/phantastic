import type { MigrationResponse, MigrationSeriesResponse } from "#lib/api/index.ts";
import { statusEntry } from "#lib/components/badges/status.ts";
import { m } from "#paraglide/messages.js";

// The words the migrations pages put on a row (Phase 6 D5). Each map is typed over the generated
// enum, so a value the backend adds fails `pnpm check` until it is placed. `status` is for display
// only; actions read `execution_status` (guide rules 1 and 2).

export type ExecutionStatus = NonNullable<MigrationResponse["execution_status"]>;
export type DisplayStatus = NonNullable<MigrationResponse["status"]>;
export type RiskLevel = NonNullable<MigrationResponse["risk_level"]>;
export type SeriesStatus = MigrationSeriesResponse["status"];

export const EXECUTION_STATUSES = [
  "pending",
  "applied",
  "failed",
  "skipped",
  "superseded",
] as const satisfies readonly ExecutionStatus[];

/** Lowest to highest, as the risk filter lists them. */
export const RISK_LEVELS = [
  "safe",
  "normal",
  "risky",
  "destructive",
  "security_sensitive",
] as const satisfies readonly RiskLevel[];

/**
 * The display status to badge, or `unknown` with the server's label when it gave one. `null` and a
 * value this build does not know are both unknown, never guessed from other fields.
 */
export type ShownStatus =
  { known: true; status: DisplayStatus } | { known: false; label: string | null };

export function displayStatus(
  row: Pick<MigrationResponse, "status" | "status_label">
): ShownStatus {
  const status = row.status;
  if (status != null && statusEntry("migration", status)) return { known: true, status };
  return { known: false, label: row.status_label ?? null };
}

/** `generated_by` is a free string; these are the documented values (migrations.md). */
const ORIGINS = {
  manual: m.migration_origin_manual,
  diff: m.migration_origin_diff,
  ai: m.migration_origin_ai,
  auto: m.migration_origin_auto,
  restore: m.migration_origin_restore,
  promotion: m.migration_origin_promotion,
  baseline: m.migration_origin_baseline,
  rewind: m.migration_origin_rewind,
  query_editor: m.migration_origin_query_editor,
} as const;

export type Origin = keyof typeof ORIGINS | "other";

/** Every origin a filter can pick, the documented ones first and "other" last. */
export const ORIGIN_VALUES: readonly Origin[] = [
  ...(Object.keys(ORIGINS) as (keyof typeof ORIGINS)[]),
  "other",
];

export function originOf(generatedBy: string | null | undefined): Origin {
  return generatedBy != null && Object.hasOwn(ORIGINS, generatedBy)
    ? (generatedBy as keyof typeof ORIGINS)
    : "other";
}

export function originLabel(origin: Origin): string {
  return origin === "other" ? m.migration_origin_other() : ORIGINS[origin]();
}

/** A change made outside Calyphant and captured, rather than written here (D5). */
export function isExternal(
  row: Pick<MigrationResponse, "provenance" | "actor_kind" | "is_external_capture">
): boolean {
  return (
    row.is_external_capture === true ||
    row.actor_kind === "external" ||
    row.provenance === "external"
  );
}

const SERIES_STATUS = {
  active: m.migration_series_active,
  archived: m.migration_series_archived,
  merged: m.migration_series_merged,
  abandoned: m.migration_series_abandoned,
} satisfies Record<SeriesStatus, () => string>;

export function seriesStatusLabel(status: string | null | undefined): string | null {
  return status != null && Object.hasOwn(SERIES_STATUS, status)
    ? SERIES_STATUS[status as SeriesStatus]()
    : null;
}
