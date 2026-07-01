import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/monitoring.md");
const monitoringApi = read("src/lib/api/platform/monitoring.ts");
const types = read("src/lib/api/types.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include ${needle}`);
}

// Docs: Route exists
assertIncludes(docs, "## GET /{connection_id}/health-report", "docs route heading");
assertIncludes(docs, "10/minute", "docs rate limit");
assertIncludes(docs, "Health Report", "docs header");

// Docs: Visualization
assertIncludes(docs, "Gauge / arc cards", "docs gauges visualization");
assertIncludes(docs, "Donut / pie chart", "docs status_counts visualization");
assertIncludes(docs, "Radar / spider chart", "docs category_scores visualization");
assertIncludes(docs, "Single number card", "docs score visualization");
assertIncludes(docs, "Alert list", "docs findings visualization");

// Docs: Response fields
assertIncludes(docs, '"overall_status"', "docs overall_status");
assertIncludes(docs, '"gauges"', "docs gauges");
assertIncludes(docs, '"findings"', "docs findings");
assertIncludes(docs, '"category_scores"', "docs category_scores");
assertIncludes(docs, '"status_counts"', "docs status_counts");

// Types: MonitoringHealthReport
assertIncludes(types, "export interface MonitoringHealthReport", "types MonitoringHealthReport");
assertIncludes(types, "overall_status: MonitoringHealthStatus", "types overall_status");
assertIncludes(types, "score: number", "types score");
assertIncludes(types, "gauges: MonitoringHealthGauge[]", "types gauges");
assertIncludes(types, "findings: MonitoringHealthFinding[]", "types findings");
assertIncludes(types, "category_scores: MonitoringCategoryScore[]", "types category_scores");
assertIncludes(types, "status_counts: MonitoringStatusCounts", "types status_counts");

// Types: MonitoringHealthGauge
assertIncludes(types, "export interface MonitoringHealthGauge", "types MonitoringHealthGauge");
assertIncludes(types, "label: string", "types gauge label");
assertIncludes(types, "value: number", "types gauge value");
assertIncludes(types, "threshold_warning: number | null", "types threshold_warning");
assertIncludes(types, "threshold_critical: number | null", "types threshold_critical");

// Types: MonitoringHealthFinding
assertIncludes(types, "export interface MonitoringHealthFinding", "types MonitoringHealthFinding");
assertIncludes(types, "title: string", "types finding title");
assertIncludes(types, "detail: string", "types finding detail");
assertIncludes(types, "remediation: string", "types finding remediation");
assertIncludes(types, "sql_hint?: string | null", "types sql_hint");

// Types: MonitoringCategoryScore
assertIncludes(types, "export interface MonitoringCategoryScore", "types MonitoringCategoryScore");
assertIncludes(types, "category:", "types category");
assertIncludes(types, "score: number", "types category score");
assertIncludes(types, "status:", "types category status");

// Types: MonitoringStatusCounts
assertIncludes(types, "export interface MonitoringStatusCounts", "types MonitoringStatusCounts");
assertIncludes(types, "healthy: number", "types healthy count");
assertIncludes(types, "warning: number", "types warning count");
assertIncludes(types, "critical: number", "types critical count");

// MonitoringApi: getHealthReport method
assertIncludes(monitoringApi, "getHealthReport(", "monitoringApi getHealthReport");
assertIncludes(monitoringApi, "/health-report", "monitoringApi /health-report path");

console.log("Monitoring health-report contract is aligned.");