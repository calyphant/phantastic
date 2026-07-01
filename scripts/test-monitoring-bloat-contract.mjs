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
assertIncludes(docs, "## GET /{connection_id}/bloat", "docs route heading");
assertIncludes(docs, "Dead tuple ratio per table", "docs description");
assertIncludes(docs, "10/minute", "docs rate limit");
assertIncludes(docs, "Bar chart", "docs visualization");
assertIncludes(docs, "data[].bloat_ratio_pct", "docs data key");

// Docs: Response fields
assertIncludes(docs, '"tablename"', "docs tablename");
assertIncludes(docs, '"bloat_ratio_pct"', "docs bloat_ratio_pct");
assertIncludes(docs, '"last_autovacuum"', "docs last_autovacuum");

// Types: MonitoringBloatMetric
assertIncludes(types, "export interface MonitoringBloatMetric", "types MonitoringBloatMetric");
assertIncludes(types, "schemaname: string", "types schemaname");
assertIncludes(types, "tablename: string", "types tablename");
assertIncludes(types, "total_size: string", "types total_size");
assertIncludes(types, "total_bytes: number", "types total_bytes");
assertIncludes(types, "bloat_ratio_pct: number", "types bloat_ratio_pct");
assertIncludes(types, "last_autovacuum: string | null", "types last_autovacuum");
assertIncludes(types, "last_autoanalyze: string | null", "types last_autoanalyze");

// MonitoringApi: listBloat method
assertIncludes(monitoringApi, "listBloat(", "monitoringApi listBloat");
assertIncludes(monitoringApi, "/bloat", "monitoringApi /bloat path");

console.log("Monitoring bloat contract is aligned.");