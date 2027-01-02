import type { MetricStatus } from "#lib/api/index.ts";
import type { Tone } from "#lib/components/badges/status.ts";

/**
 * Threshold boundaries documented in `src/docs/api/monitoring.md`. The backend evaluates all
 * gauges and findings server-side; these constants drive consistent legend bands, table row cues,
 * and threshold labels without duplicating threshold logic across views.
 */
export const CACHE_HIT_RATIO_THRESHOLDS = { warningBelow: 99, criticalBelow: 95 } as const;
export const CONNECTION_UTILIZATION_THRESHOLDS = { warningAbove: 70, criticalAbove: 85 } as const;
export const CONNECTION_CHURN_THRESHOLDS = { warningAbove: 10, criticalAbove: 50 } as const;
export const BLOAT_RATIO_THRESHOLDS = { warningAbove: 5, criticalAbove: 20 } as const;
export const REPLICATION_LAG_SECONDS_THRESHOLDS = { warningAbove: 10, criticalAbove: 60 } as const;
export const XID_PERCENT_USED_THRESHOLDS = { warningAbove: 50, criticalAbove: 75 } as const;
export const LONG_TXN_SECONDS_THRESHOLDS = { warningAbove: 300, criticalAbove: 900 } as const;
export const CHECKPOINT_REQUESTED_PCT_THRESHOLDS = {
  warningAbove: 50,
  criticalAbove: 80,
} as const;

export function classifyAboveThreshold(
  value: number | null | undefined,
  warningAbove: number,
  criticalAbove?: number
): MetricStatus {
  if (value === null || value === undefined || !Number.isFinite(value)) return "unknown";
  if (criticalAbove !== undefined && value > criticalAbove) return "critical";
  if (value > warningAbove) return "warning";
  return "healthy";
}

export function classifyBelowThreshold(
  value: number | null | undefined,
  warningBelow: number,
  criticalBelow: number
): MetricStatus {
  if (value === null || value === undefined || !Number.isFinite(value)) return "unknown";
  if (value < criticalBelow) return "critical";
  if (value < warningBelow) return "warning";
  return "healthy";
}

const METRIC_TONE = {
  healthy: "success",
  warning: "warning",
  critical: "danger",
  unknown: "neutral",
} satisfies Record<MetricStatus, Tone>;

export function metricStatusTone(status: MetricStatus): Tone {
  return METRIC_TONE[status];
}
