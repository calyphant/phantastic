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
assertIncludes(docs, "## GET /{connection_id}/transactions", "docs route heading");
assertIncludes(docs, "30/minute", "docs rate limit");
assertIncludes(docs, "data[].txn_duration_seconds", "docs data key");

// Types: MonitoringTransactionMetric
assertIncludes(types, "export interface MonitoringTransactionMetric", "types MonitoringTransactionMetric");
assertIncludes(types, "pid: number", "types pid");
assertIncludes(types, "usename: string", "types usename");
assertIncludes(types, "txn_duration_seconds: number", "types txn_duration_seconds");
assertIncludes(types, "query: string", "types query");

// MonitoringApi: listTransactions method
assertIncludes(monitoringApi, "listTransactions(", "monitoringApi listTransactions");
assertIncludes(monitoringApi, "/transactions", "monitoringApi /transactions path");

console.log("Monitoring transactions contract is aligned.");