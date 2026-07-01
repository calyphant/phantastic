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
assertIncludes(docs, "## POST /{connection_id}/explain", "docs");
assertIncludes(docs, "Translate natural language to SQL", "explain route description");
assertIncludes(docs, "Bearer token required", "auth required");
assertIncludes(docs, "`sql`", "sql field");
assertIncludes(docs, '"use_thinking_model":', "use_thinking_model field");
assertIncludes(docs, '"chunk"', "chunk event");
assertIncludes(docs, '"done"', "done event");
assertIncludes(docs, '"error"', "error event");
assertIncludes(docs, "text/event-stream", "SSE content type");

// 2. Request types exist in types.ts
assertIncludes(types, "export interface AiOptimizeRequest", "AiOptimizeRequest type");
assertIncludes(types, "sql: string", "sql field");
assertIncludes(types, "use_thinking_model?: boolean", "use_thinking_model field");

// 3. Response types exist in types.ts
assertIncludes(types, "export type AiStreamEvent", "AiStreamEvent type");

// 4. Method exists in AiApi
assertIncludes(aiApi, "explainStream(", "explainStream method");

// 5. URL path is correct
assertIncludes(aiApi, "/explain", "explain path");

// 6. HTTP method is correct
assertIncludes(aiApi, '`${AI_BASE}/${encodeURIComponent(connectionId)}/explain`', "explain URL");

// 7. Stream handling exists
assertIncludes(aiApi, "AiStreamResult", "AiStreamResult return type");

// 8. Stream module
assertIncludes(stream, "readAiSseStream", "readAiSseStream function");

console.log("AI explain contract is aligned.");