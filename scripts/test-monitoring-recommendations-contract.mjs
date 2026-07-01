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
assertIncludes(docs, "## POST /{connection_id}/recommendations", "docs route heading");
assertIncludes(docs, "3/minute", "docs rate limit");

// Docs: Request params
assertIncludes(docs, "schema_name", "docs schema_name param");
assertIncludes(docs, "min_ms", "docs min_ms param");

// Docs: Response
assertIncludes(docs, '"recommendation_count"', "docs recommendation_count");
assertIncludes(docs, '"recommendations"', "docs recommendations");
assertIncludes(docs, "impact", "docs impact field");
assertIncludes(docs, "CREATE INDEX", "docs sql field");

// Types: MonitoringRecommendationsResponse
assertIncludes(types, "export interface MonitoringRecommendationsResponse", "types MonitoringRecommendationsResponse");
assertIncludes(types, "connection_id: string", "types connection_id");
assertIncludes(types, "schema: string", "types schema");
assertIncludes(types, "recommendation_count: number", "types recommendation_count");
assertIncludes(types, "recommendations: MonitoringRecommendation[]", "types recommendations");

// Types: MonitoringRecommendation
assertIncludes(types, "export interface MonitoringRecommendation", "types MonitoringRecommendation");
assertIncludes(types, "title: string", "types recommendation title");
assertIncludes(types, "reason: string", "types recommendation reason");
assertIncludes(types, "impact: MonitoringRecommendationImpact", "types recommendation impact");
assertIncludes(types, "sql: string", "types recommendation sql");
assertIncludes(types, "table: string", "types recommendation table");
assertIncludes(types, "affected_queries: string[]", "types affected_queries");

// Types: MonitoringRecommendationImpact
assertIncludes(types, "export type MonitoringRecommendationImpact", "types MonitoringRecommendationImpact");
assertIncludes(types, '"high" | "medium" | "low"', "types impact values");

// Types: MonitoringRecommendationParams
assertIncludes(types, "export interface MonitoringRecommendationParams", "types MonitoringRecommendationParams");
assertIncludes(types, "schema_name?: string", "types params schema_name");
assertIncludes(types, "min_ms?: number", "types params min_ms");

// MonitoringApi: createRecommendations method
assertIncludes(monitoringApi, "createRecommendations(", "monitoringApi createRecommendations");
assertIncludes(monitoringApi, "/recommendations", "monitoringApi /recommendations path");

console.log("Monitoring recommendations contract is aligned.");