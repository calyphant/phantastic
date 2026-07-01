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
assertIncludes(docs, "## GET /{connection_id}/cache", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "Two gauge cards", "docs visualization");
assertIncludes(docs, "table_cache_hit_ratio", "docs table_cache_hit_ratio");
assertIncludes(docs, "index_cache_hit_ratio", "docs index_cache_hit_ratio");
assertIncludes(docs, "Green above 99%", "docs threshold");

// Types: MonitoringCacheMetric
assertIncludes(types, "export interface MonitoringCacheMetric", "types MonitoringCacheMetric");
assertIncludes(types, "heap_read: number", "types heap_read");
assertIncludes(types, "heap_hit: number", "types heap_hit");
assertIncludes(types, "table_cache_hit_ratio: number", "types table_cache_hit_ratio");
assertIncludes(types, "idx_read: number", "types idx_read");
assertIncludes(types, "idx_hit: number", "types idx_hit");
assertIncludes(types, "index_cache_hit_ratio: number", "types index_cache_hit_ratio");

// MonitoringApi: getCache method
assertIncludes(monitoringApi, "getCache(", "monitoringApi getCache");
assertIncludes(monitoringApi, "/cache", "monitoringApi /cache path");

console.log("Monitoring cache contract is aligned.");