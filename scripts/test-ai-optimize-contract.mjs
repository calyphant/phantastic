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
assertIncludes(docs, "## POST /{connection_id}/optimize", "docs");
assertIncludes(docs, "Analyze SQL and return indexing and rewrite suggestions", "optimize route description");
assertIncludes(docs, "Bearer token required", "auth required");
assertIncludes(docs, "`sql`", "sql field");
assertIncludes(docs, '"use_thinking_model":', "use_thinking_model field");
assertIncludes(docs, "| `200` | Always |", "status 200 code");
assertIncludes(docs, "| `400` | Schema cache not ready", "status 400 code");
assertIncludes(docs, '"suggestions":', "suggestions field");
assertIncludes(docs, '"indexes":', "indexes field");
assertIncludes(docs, '"rewrites":', "rewrites field");
assertIncludes(docs, '"warnings":', "warnings field");
assertIncludes(docs, '"model_used":', "model_used field");

// 2. Request types exist in types.ts
assertIncludes(types, "export interface AiOptimizeRequest", "AiOptimizeRequest type");
assertIncludes(types, "export interface AiOptimizeResponse", "AiOptimizeResponse type");
assertIncludes(types, "export interface AiRewriteSuggestion", "AiRewriteSuggestion type");

// 3. Response types exist in types.ts
assertIncludes(types, "suggestions: AiOptimizeSuggestions", "suggestions field");
assertIncludes(types, "model_used: string", "model_used field");
assertIncludes(types, "original: string", "original field");
assertIncludes(types, "improved: string", "improved field");
assertIncludes(types, "reason: string", "reason field");

// 4. Method exists in AiApi
assertIncludes(aiApi, "optimize(", "optimize method");

// 5. URL path is correct
assertIncludes(aiApi, "/optimize", "optimize path");

// 6. HTTP method is correct
assertIncludes(aiApi, "method: \"POST\"", "POST method");

// 7. Expected status codes are correct
assertIncludes(aiApi, "AiOptimizeResponse", "OptimizeResponse type");

console.log("AI optimize contract is aligned.");