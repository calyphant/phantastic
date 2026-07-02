import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#generateSqlStream: verifies it targets the
// /{connection_id}/sql route via the shared openStream() SSE plumbing, with
// the connection id percent-encoded -- independent of how ai.md words it.

const method = matchMethodBlock(aiApi, /\n  generateSqlStream\(/);

assert.match(method, /connectionId: string/, "generateSqlStream takes a connectionId param");
assert.match(method, /body: AiGenerateSqlRequest/, "generateSqlStream takes an AiGenerateSqlRequest body");
assert.match(method, /this\.openStream\(/, "generateSqlStream delegates to the shared SSE opener");
assert.ok(
  method.includes("`${AI_BASE}/${encodeURIComponent(connectionId)}/sql`"),
  "generateSqlStream uses the expected path template with the connection id percent-encoded"
);

// The shared openStream() helper is what actually issues the POST, sets
// Content-Type, forwards the bearer token, and validates the event-stream
// content type -- assert those invariants once, generically.
const openStream = matchMethodBlock(aiApi, /\n  private async openStream\(/);
assert.match(openStream, /method:\s*"POST"/, "openStream always issues POST");
assert.match(openStream, /"Content-Type":\s*"application\/json"/, "openStream sends JSON request bodies");
assert.match(openStream, /body:\s*JSON\.stringify\(body\)/, "openStream serializes the request body");
assert.match(
  openStream,
  /if\s*\(token\)\s*headers\.set\("Authorization",\s*`Bearer \$\{token\}`\)/,
  "openStream forwards the bearer token when present"
);
assert.match(
  openStream,
  /meta\.contentType\.includes\("text\/event-stream"\)/,
  "openStream rejects responses that are not actually an event stream"
);
assert.match(
  openStream,
  /error\.name === "AbortError"|options\.signal\?\.aborted/,
  "openStream is abort-signal aware"
);

assert.ok(
  packageJson.scripts["test:ai-generate-sql-stream"],
  "package.json registers test:ai-generate-sql-stream"
);
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-generate-sql-stream"),
  "test:ai runs test:ai-generate-sql-stream"
);

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function findMatchingParen(source, openParenIndex) {
  let depth = 0;
  for (let index = openParenIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(" || char === "{" || char === "[") depth += 1;
    if (char === ")" || char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  assert.fail("Unbalanced parens");
}

function readBalancedBlock(source, start, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail("Missing closing brace");
}
