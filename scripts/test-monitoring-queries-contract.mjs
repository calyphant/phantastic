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
assertIncludes(docs, "## GET /{connection_id}/queries", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "Sortable table", "docs visualization");
assertIncludes(docs, "data[].avg_ms", "docs data key");
assertIncludes(docs, "cache_hit_pct < 95", "docs cache_hit threshold");
assertIncludes(docs, "min_ms", "docs min_ms param");
assertIncludes(docs, "limit", "docs limit param");

// Docs: Response fields
assertIncludes(docs, '"query"', "docs query field");
assertIncludes(docs, '"calls"', "docs calls field");
assertIncludes(docs, '"avg_ms"', "docs avg_ms field");
assertIncludes(docs, '"cache_hit_pct"', "docs cache_hit_pct");

// Types: MonitoringQueryMetric
assertIncludes(types, "export interface MonitoringQueryMetric", "types MonitoringQueryMetric");
assertIncludes(types, "query: string", "types query");
assertIncludes(types, "calls: number", "types calls");
assertIncludes(types, "avg_ms: number", "types avg_ms");
assertIncludes(types, "total_ms: number", "types total_ms");
assertIncludes(types, "min_ms: number", "types min_ms");
assertIncludes(types, "max_ms: number", "types max_ms");
assertIncludes(types, "rows: number", "types rows");
assertIncludes(types, "cache_hit_pct: number", "types cache_hit_pct");

// Types: MonitoringQueriesParams
assertIncludes(types, "export interface MonitoringQueriesParams", "types MonitoringQueriesParams");
assertIncludes(types, "min_ms?: number", "types min_ms param");
assertIncludes(types, "limit?: number", "types limit param");

// MonitoringApi: listQueries method
assertIncludes(monitoringApi, "listQueries(", "monitoringApi listQueries");
assertIncludes(monitoringApi, "/queries", "monitoringApi /queries path");

console.log("Monitoring queries contract is aligned.");