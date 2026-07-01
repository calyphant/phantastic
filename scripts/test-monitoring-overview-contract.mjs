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
assertIncludes(docs, "## GET /{connection_id}/overview", "docs route heading");
assertIncludes(docs, "Bearer <access_token>", "docs auth");
assertIncludes(docs, "30/minute", "docs rate limit");
assertIncludes(docs, "total_size", "docs total_size field");
assertIncludes(docs, "total_bytes", "docs total_bytes field");
assertIncludes(docs, "active_connections", "docs active_connections");
assertIncludes(docs, "max_connections", "docs max_connections");
assertIncludes(docs, "cache_hit_ratio", "docs cache_hit_ratio");
assertIncludes(docs, "pg_version", "docs pg_version");
assertIncludes(docs, "monitoring_available", "docs monitoring_available");
assertIncludes(docs, "restricted_features", "docs restricted_features");

// Docs: Response shape
assertIncludes(docs, '"total_size": "1.2 GB"', "docs example response");
assertIncludes(docs, '"monitoring_available": true', "docs example monitoring_available");
assertIncludes(docs, '"restricted_features": []', "docs example restricted_features");

// Docs: Status codes
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");
assertIncludes(docs, "404", "docs 404 status");
assertIncludes(docs, "503", "docs 503 status");

// Types: MonitoringOverview
assertIncludes(types, "export interface MonitoringOverview", "types MonitoringOverview");
assertIncludes(types, "total_size: string", "types total_size");
assertIncludes(types, "total_bytes: number", "types total_bytes");
assertIncludes(types, "active_connections: number", "types active_connections");
assertIncludes(types, "total_connections: number", "types total_connections");
assertIncludes(types, "max_connections: number", "types max_connections");
assertIncludes(types, "tables:", "types tables");
assertIncludes(types, "indexes:", "types indexes");
assertIncludes(types, "cache_hit_ratio: number", "types cache_hit_ratio");
assertIncludes(types, "database_name:", "types database_name");
assertIncludes(types, "pg_version:", "types pg_version");
assertIncludes(types, "monitoring_available: boolean", "types monitoring_available");
assertIncludes(types, "restricted_features: string[]", "types restricted_features");

// Types: Enums
assertIncludes(types, "export type MonitoringHealthStatus", "types MonitoringHealthStatus");
assertIncludes(types, '"healthy" | "warning" | "critical" | "unknown"', "types health status values");

// MonitoringApi: getOverview method
assertIncludes(monitoringApi, "getOverview(connectionId: string", "monitoringApi getOverview");
assertIncludes(monitoringApi, "/overview", "monitoringApi /overview path");
assertIncludes(monitoringApi, "MonitoringOverview", "monitoringApi MonitoringOverview");

console.log("Monitoring overview contract is aligned.");