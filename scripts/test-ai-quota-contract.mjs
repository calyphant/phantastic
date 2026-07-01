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
assertIncludes(docs, "## GET /quota", "docs");
assertIncludes(docs, "| `200` | Always", "status 200 code");
assertIncludes(docs, "| `429` | Rate limit exceeded |", "status 429 code");
assertIncludes(docs, '"tier":', "tier field");
assertIncludes(docs, '"daily_limit":', "daily_limit field");
assertIncludes(docs, '"used_today":', "used_today field");
assertIncludes(docs, '"remaining":', "remaining field");
assertIncludes(docs, '"unlimited":', "unlimited field");
assertIncludes(docs, '"resets_at":', "resets_at field");

// 2. Request types exist in types.ts
assertIncludes(types, "export interface AiQuotaResponse", "AiQuotaResponse type");
assertIncludes(types, "tier: string", "tier field");
assertIncludes(types, "daily_limit: number", "daily_limit field");
assertIncludes(types, "used_today: number", "used_today field");
assertIncludes(types, "remaining: number", "remaining field");
assertIncludes(types, "unlimited: boolean", "unlimited field");
assertIncludes(types, "resets_at: string", "resets_at field");

// 4. Method exists in AiApi
assertIncludes(aiApi, "quota(", "quota method");

// 5. URL path is correct
assertIncludes(aiApi, "`${AI_BASE}/quota`", "quota path");

// 6. HTTP method is correct
assertIncludes(aiApi, "method: \"GET\"", "GET method for quota");

// 7. Expected status codes are correct
assertIncludes(aiApi, "expectedStatuses: [200]", "expected 200 status");

// 8. Auth required for quota endpoint
assertIncludes(aiApi, "auth: true", "auth required");

console.log("AI quota contract is aligned.");