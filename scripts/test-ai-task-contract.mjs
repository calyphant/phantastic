import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/ai.md");
const aiApi = read("src/lib/api/ai/ai.ts");
const types = read("src/lib/api/types.ts");
const stream = read("src/lib/api/ai/stream.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include "${needle}"`);
}

// Tests verifying:
// 1. Route exists in docs (heading, status codes)
assertIncludes(docs, "## POST /{connection_id}/task", "docs");
assertIncludes(docs, "Run a typed AI task via the ai.v1 contract", "task route description");
assertIncludes(docs, "Bearer token required", "auth required");
assertIncludes(docs, '"contract_version":', "contract_version field");
assertIncludes(docs, '"task":', "task field");
assertIncludes(docs, '"intent":', "intent field");
assertIncludes(docs, '"context":', "context field");
assertIncludes(docs, '"safety":', "safety field");
assertIncludes(docs, "| `200` | Task completed |", "status 200 code");
assertIncludes(docs, "| `422` | Missing", "status 422 code");
assertIncludes(docs, "ai.v1", "contract version");
assertIncludes(docs, '"summary":', "summary field");
assertIncludes(docs, '"analysis":', "analysis field");
assertIncludes(docs, '"evidence":', "evidence field");
assertIncludes(docs, '"assumptions":', "assumptions field");
assertIncludes(docs, '"suggested_actions":', "suggested_actions field");
assertIncludes(docs, '"confidence":', "confidence field");
assertIncludes(docs, '"meta":', "meta field");

// 2. Request types exist in types.ts
assertIncludes(types, "export interface AiTaskRequest", "AiTaskRequest type");
assertIncludes(types, "contract_version?: \"ai.v1\"", "contract_version field");
assertIncludes(types, "task: AiTaskType", "task field");
assertIncludes(types, "intent: string", "intent field");
assertIncludes(types, "context?: AiTaskContext", "context field");
assertIncludes(types, "safety: AiTaskSafety", "safety field");

// 3. Response types exist in types.ts
assertIncludes(types, "export interface AiTaskResponse", "AiTaskResponse type");
assertIncludes(types, "contract_version: \"ai.v1\"", "contract_version response field");
assertIncludes(types, "task: AiTaskType", "task response field");
assertIncludes(types, "summary: string", "summary field");
assertIncludes(types, "analysis: string", "analysis field");
assertIncludes(types, "evidence: AiTaskEvidence[]", "evidence field");
assertIncludes(types, "assumptions: string[]", "assumptions field");
assertIncludes(types, "suggested_actions: AiSuggestedAction[]", "suggested_actions field");
assertIncludes(types, "confidence: AiTaskConfidence", "confidence field");
assertIncludes(types, "safety: AiTaskResponseSafety", "safety response field");
assertIncludes(types, "meta: AiTaskMeta", "meta field");

// 4. Method exists in AiApi
assertIncludes(aiApi, "task(", "task method");

// 5. URL path is correct
assertIncludes(aiApi, "/task", "task path");

// 6. HTTP method is correct
assertIncludes(aiApi, "method: \"POST\"", "POST method");

// 7. Task types exist
assertIncludes(types, 'export type AiTaskType =', "AiTaskType");
assertIncludes(types, '"query_explain"', "query_explain task");
assertIncludes(types, '"query_optimize"', "query_optimize task");
assertIncludes(types, '"table_explain"', "table_explain task");
assertIncludes(types, '"schema_assist"', "schema_assist task");
assertIncludes(types, '"result_analyze"', "result_analyze task");
assertIncludes(types, '"error_fix"', "error_fix task");

// 8. Safety mode
assertIncludes(types, 'export type AiSafetyMode = "read_only_assistant"', "AiSafetyMode");
assertIncludes(aiApi, "READ_ONLY_SAFETY", "read only safety constant");

console.log("AI task contract is aligned.");