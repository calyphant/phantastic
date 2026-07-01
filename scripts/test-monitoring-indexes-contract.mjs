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
assertIncludes(docs, "## GET /{connection_id}/indexes", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "Sortable table with heat", "docs visualization");
assertIncludes(docs, "data[].scans", "docs data key");
assertIncludes(docs, "is_unused && !is_primary", "docs unused flag");

// Docs: Response fields
assertIncludes(docs, '"index_name"', "docs index_name");
assertIncludes(docs, '"table_name"', "docs table_name");
assertIncludes(docs, '"scans"', "docs scans");
assertIncludes(docs, '"is_unused"', "docs is_unused");
assertIncludes(docs, '"is_primary"', "docs is_primary");

// Types: MonitoringIndexMetric
assertIncludes(types, "export interface MonitoringIndexMetric", "types MonitoringIndexMetric");
assertIncludes(types, "index_name: string", "types index_name");
assertIncludes(types, "table_name: string", "types table_name");
assertIncludes(types, "size: string", "types size");
assertIncludes(types, "size_bytes: number", "types size_bytes");
assertIncludes(types, "scans: number", "types scans");
assertIncludes(types, "tuples_read: number", "types tuples_read");
assertIncludes(types, "tuples_fetched: number", "types tuples_fetched");
assertIncludes(types, "is_unique: boolean", "types is_unique");
assertIncludes(types, "is_primary: boolean", "types is_primary");
assertIncludes(types, "is_unused: boolean", "types is_unused");

// MonitoringApi: listIndexes method
assertIncludes(monitoringApi, "listIndexes(", "monitoringApi listIndexes");
assertIncludes(monitoringApi, "/indexes", "monitoringApi /indexes path");

console.log("Monitoring indexes contract is aligned.");