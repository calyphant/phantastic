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
assertIncludes(docs, "## POST /{connection_id}/sql", "docs");
assertIncludes(docs, "| `200` | Stream opened", "status 200 code");
assertIncludes(docs, "| `400` | Schema cache not ready |", "status 400 code");
assertIncludes(docs, "| `403` | Connection not in workspace |", "status 403 code");
assertIncludes(docs, "| `429` | Quota exhausted |", "status 429 code");
assertIncludes(docs, "| `503` | AI disabled or quota service unavailable |", "status 503 code");
assertIncludes(docs, '"natural_language":', "natural_language field");
assertIncludes(docs, '"use_thinking_model":', "use_thinking_model field");
assertIncludes(docs, '"chunk"', "chunk event");
assertIncludes(docs, '"done"', "done event");
assertIncludes(docs, '"error"', "error event");
assertIncludes(docs, "text/event-stream", "SSE content type");

// 2. Request types exist in types.ts
assertIncludes(types, "export interface AiGenerateSqlRequest", "AiGenerateSqlRequest type");
assertIncludes(types, "natural_language: string", "natural_language field");
assertIncludes(types, "use_thinking_model?: boolean", "use_thinking_model field");

// 3. Response types exist in types.ts
assertIncludes(types, "export type AiStreamEvent", "AiStreamEvent type");
assertIncludes(types, "{ type: \"chunk\"; text: string }", "chunk event type");
assertIncludes(types, "{ type: \"done\" }", "done event type");
assertIncludes(types, "{ type: \"error\"; error: string", "error event type");

// 4. Method exists in AiApi
assertIncludes(aiApi, "generateSqlStream(", "generateSqlStream method");

// 5. URL path is correct
assertIncludes(aiApi, "/sql", "sql path");

// 6. HTTP method is correct
assertIncludes(aiApi, "method: \"POST\"", "POST method for generate SQL");

// 7. Stream handling exists
assertIncludes(aiApi, "text/event-stream", "SSE content type check");
assertIncludes(aiApi, "AiStreamResult", "AiStreamResult return type");

// 8. Stream module
assertIncludes(stream, "readAiSseStream", "readAiSseStream function");

console.log("AI generate-sql contract is aligned.");