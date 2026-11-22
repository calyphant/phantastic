import { isApiError } from "#lib/api/index.ts";
import type { PlanLimitKey } from "#lib/domain/access/actions.ts";
import { formatBytes, formatDuration } from "#lib/domain/format/quantity.ts";
import { m } from "#paraglide/messages.js";

// Plan limits reached at the moment of acting (billing.md, "Plan limits across the console").
// Controls are disabled before the attempt from `GET /billing/limits`, but a limit can change
// between that read and the action, so every domain's 402 lands here too.

/**
 * A refusal because the plan is used up: a `402` from any route, or the access check's
 * `plan_limit` blocker. Neither carries the limit in a typed body, so the caller names the limit
 * it hit and passes the figures it already holds.
 */
export function isPlanLimit(value: unknown): boolean {
  if (isApiError(value)) return value.status === 402;
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    (value as { code: unknown }).code === "plan_limit"
  );
}

type Unit = "count" | "bytes" | "seconds" | "days";

interface LimitEntry {
  label: () => string;
  unit: Unit;
}

const LIMITS = {
  ai_requests_per_day: { label: m.limit_ai_requests_per_day, unit: "count" },
  backup_retention_days: { label: m.limit_backup_retention_days, unit: "days" },
  backups: { label: m.limit_backups, unit: "count" },
  connections: { label: m.limit_connections, unit: "count" },
  export_max_rows: { label: m.limit_export_max_rows, unit: "count" },
  handpick_max_tables: { label: m.limit_handpick_max_tables, unit: "count" },
  max_backup_storage_bytes: { label: m.limit_max_backup_storage_bytes, unit: "bytes" },
  max_concurrent_backup_jobs: { label: m.limit_max_concurrent_backup_jobs, unit: "count" },
  max_concurrent_imports: { label: m.limit_max_concurrent_imports, unit: "count" },
  max_concurrent_restore_jobs: { label: m.limit_max_concurrent_restore_jobs, unit: "count" },
  max_import_rows_per_job: { label: m.limit_max_import_rows_per_job, unit: "count" },
  max_monthly_egress_bytes: { label: m.limit_max_monthly_egress_bytes, unit: "bytes" },
  min_backup_interval_seconds: { label: m.limit_min_backup_interval_seconds, unit: "seconds" },
  query_timeout_seconds: { label: m.limit_query_timeout_seconds, unit: "seconds" },
  saved_queries: { label: m.limit_saved_queries, unit: "count" },
  streaming_rows: { label: m.limit_streaming_rows, unit: "count" },
  workspace_members: { label: m.limit_workspace_members, unit: "count" },
} satisfies Record<PlanLimitKey, LimitEntry>;

/** The limit's name, as the plans page calls it. */
export const limitLabel = (key: PlanLimitKey): string => LIMITS[key].label();

/**
 * A limit's figure in its unit, or `null` when it is not a finite number. Counts stay exact here
 * (a limit is read against usage, and "12K" of "12,000" hides the gap).
 */
export function formatLimit(key: PlanLimitKey, value: number, locale: string): string | null {
  if (!Number.isFinite(value)) return null;
  switch (LIMITS[key].unit) {
    case "bytes":
      return formatBytes(value, locale);
    case "seconds":
      return formatDuration(value * 1000, locale);
    case "days":
      return m.limit_days({ count: value });
    case "count":
      return new Intl.NumberFormat(locale).format(value);
  }
}
