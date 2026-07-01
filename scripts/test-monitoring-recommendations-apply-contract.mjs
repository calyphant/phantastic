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
assertIncludes(docs, "## POST /{connection_id}/recommendations/apply", "docs route heading");
assertIncludes(docs, "no rate limit", "docs no rate limit");

// Docs: Request body
assertIncludes(docs, '"sql"', "docs sql field");
assertIncludes(docs, '"label"', "docs label field");
assertIncludes(docs, '"apply_immediately"', "docs apply_immediately field");

// Docs: Response - success shape
assertIncludes(docs, '"migration_id"', "docs migration_id");
assertIncludes(docs, '"version"', "docs version");
assertIncludes(docs, '"syntax_valid": true', "docs syntax_valid true");
assertIncludes(docs, '"applied"', "docs applied");
assertIncludes(docs, '"apply_error"', "docs apply_error");
assertIncludes(docs, '"message"', "docs message");

// Docs: Response - syntax failure shape
assertIncludes(docs, '"syntax_valid": false', "docs syntax_valid false");
assertIncludes(docs, 'SQL validation failed', "docs validation failure text");

// Docs: Error codes
assertIncludes(docs, "INSUFFICIENT_PRIVILEGES", "docs INSUFFICIENT_PRIVILEGES");
assertIncludes(docs, "APPLY_LOCK_CONTENTION", "docs APPLY_LOCK_CONTENTION");

// Types: MonitoringApplyRecommendationRequest
assertIncludes(types, "export interface MonitoringApplyRecommendationRequest", "types MonitoringApplyRecommendationRequest");
assertIncludes(types, "sql: string", "types sql");
assertIncludes(types, "label: string", "types label");
assertIncludes(types, "apply_immediately?: boolean", "types apply_immediately");

// Types: MonitoringApplyRecommendationResponse (discriminated union)
assertIncludes(types, "export type MonitoringApplyRecommendationResponse", "types MonitoringApplyRecommendationResponse");
assertIncludes(types, "MonitoringApplyRecommendationSuccess", "types success variant");
assertIncludes(types, "MonitoringApplyRecommendationSyntaxFailure", "types failure variant");

// Types: MonitoringApplyRecommendationSuccess
assertIncludes(types, "export interface MonitoringApplyRecommendationSuccess", "types MonitoringApplyRecommendationSuccess");
assertIncludes(types, "migration_id: string", "types success migration_id");
assertIncludes(types, "version: string", "types success version");
assertIncludes(types, "syntax_valid: true", "types success syntax_valid");
assertIncludes(types, "applied: boolean", "types success applied");
assertIncludes(types, "apply_error: string | null", "types success apply_error");
assertIncludes(types, "message: string", "types success message");

// Types: MonitoringApplyRecommendationSyntaxFailure
assertIncludes(types, "export interface MonitoringApplyRecommendationSyntaxFailure", "types MonitoringApplyRecommendationSyntaxFailure");
assertIncludes(types, "syntax_valid: false", "types failure syntax_valid");
assertIncludes(types, "error: string", "types failure error");

// Types: MonitoringErrorCode
assertIncludes(types, "export type MonitoringErrorCode", "types MonitoringErrorCode");
assertIncludes(types, '"INSUFFICIENT_PRIVILEGES"', "types INSUFFICIENT_PRIVILEGES");
assertIncludes(types, '"APPLY_LOCK_CONTENTION"', "types APPLY_LOCK_CONTENTION");

// MonitoringApi: applyRecommendation method
assertIncludes(monitoringApi, "applyRecommendation(", "monitoringApi applyRecommendation");
assertIncludes(monitoringApi, "/recommendations/apply", "monitoringApi /recommendations/apply path");
assertIncludes(monitoringApi, "MonitoringApplyRecommendationRequest", "monitoringApi request type");
assertIncludes(monitoringApi, "MonitoringApplyRecommendationResponse", "monitoringApi response type");

console.log("Monitoring recommendations/apply contract is aligned.");