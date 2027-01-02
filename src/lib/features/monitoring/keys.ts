import type { Scope } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

/** Scoped TanStack Query keys for monitoring reports, recommendations, and metric tabs. */
export const monitoringKeys = {
  healthReport: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "monitoring", "health-report", connectionId),
  history: (scope: Scope, connectionId: string, window = "") =>
    scopedKey(scope, "monitoring", "history", connectionId, window),
  recommendations: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "monitoring", "recommendations", connectionId),
  findingPreview: (scope: Scope, connectionId: string, metric: string) =>
    scopedKey(scope, "monitoring", "finding-preview", connectionId, metric),
  metric: (scope: Scope, connectionId: string, tab: string) =>
    scopedKey(scope, "monitoring", "metric", connectionId, tab),
};
