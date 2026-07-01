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
assertIncludes(docs, "## GET /{connection_id}/tables", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "schema_name", "docs schema_name param");
assertIncludes(docs, '"public"', "docs default schema");
assertIncludes(docs, "Horizontal bar chart", "docs visualization");
assertIncludes(docs, "data[].total_bytes", "docs data key");
assertIncludes(docs, "pg_monitor", "docs pg_monitor role");

// Docs: Response
assertIncludes(docs, '"table_name"', "docs table_name field");
assertIncludes(docs, '"row_estimate"', "docs row_estimate field");
assertIncludes(docs, '"has_indexes"', "docs has_indexes field");
assertIncludes(docs, '"xid_age"', "docs xid_age field");

// Docs: Restricted envelope
assertIncludes(docs, '"data": null', "docs restricted data");
assertIncludes(docs, '"restricted": true', "docs restricted flag");

// Types: MonitoringTableMetric
assertIncludes(types, "export interface MonitoringTableMetric", "types MonitoringTableMetric");
assertIncludes(types, "table_name: string", "types table_name");
assertIncludes(types, "total_size: string", "types total_size");
assertIncludes(types, "total_bytes: number", "types total_bytes");
assertIncludes(types, "row_estimate: number", "types row_estimate");
assertIncludes(types, "has_indexes: boolean", "types has_indexes");
assertIncludes(types, "xid_age: number", "types xid_age");

// Types: MonitoringSchemaParams
assertIncludes(types, "export interface MonitoringSchemaParams", "types MonitoringSchemaParams");
assertIncludes(types, "schema_name?: string", "types schema_name param");

// Types: MonitoringRestrictedEnvelope
assertIncludes(types, "export interface MonitoringRestrictedEnvelope", "types MonitoringRestrictedEnvelope");
assertIncludes(types, "data: T | null", "types data nullable");
assertIncludes(types, "restricted: boolean", "types restricted");
assertIncludes(types, "restriction_message?: string | null", "types restriction_message");

// MonitoringApi: listTables method
assertIncludes(monitoringApi, "listTables(", "monitoringApi listTables");
assertIncludes(monitoringApi, "/tables", "monitoringApi /tables path");
assertIncludes(monitoringApi, "MonitoringRestrictedEnvelope<MonitoringTableMetric[]>", "monitoringApi return type");

console.log("Monitoring tables contract is aligned.");