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
assertIncludes(docs, "## GET /status", "docs");
assertIncludes(docs, "| `200` | Always |", "status 200 code");
assertIncludes(docs, "| `429` | Rate limit exceeded |", "status 429 code");
assertIncludes(docs, '"available": true', "response body fields");
assertIncludes(docs, '"default_model":', "default_model field");
assertIncludes(docs, '"thinking_model":', "thinking_model field");

// 2. Request types exist in types.ts
assertIncludes(types, "export interface AiStatusResponse", "AiStatusResponse type");

// 3. Response types exist in types.ts
assertIncludes(types, "available: boolean", "available field");
assertIncludes(types, "default_model: string", "default_model field");
assertIncludes(types, "thinking_model: string", "thinking_model field");

// 4. Method exists in AiApi
assertIncludes(aiApi, "status(", "status method");

// 5. URL path is correct
assertIncludes(aiApi, "`${AI_BASE}/status`", "status path");

// 6. HTTP method is correct
assertIncludes(aiApi, "method: \"GET\"", "GET method for status");

// 7. Expected status codes are correct
assertIncludes(aiApi, "expectedStatuses: [200]", "expected 200 status");

// 8. No auth required for status endpoint
assertIncludes(aiApi, "auth: false", "no auth required");

console.log("AI status contract is aligned.");