import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const stream = readFileSync("src/lib/api/ai/stream.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the AI API surface. This does not
// reference src/docs/api/ai.md on purpose: the doc is a fragile, hand
// maintained artifact and must not be a source of truth for whether the
// implementation itself is internally consistent, correctly wired, and
// behaves the way its own code claims to behave.

const routeMethods = [
  "status",
  "quota",
  "generateSqlStream",
  "explainStream",
  "optimize",
  "task",
  "taskStream",
  "schemaChange",
  "registerSqlMigration",
  // ai.chat.v1 — dark-launched multi-turn chat.
  "createChatSession",
  "chatTurnStream",
  "getChatSession",
  "deleteChatSession",
  "listChatSessions",
];
const helperMethods = ["validateConnectionId", "validateTaskRequest", "classifyFailure"];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = aiApi.match(new RegExp(`\\n  ${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `AiApi#${name} is defined exactly once`);
}

// 2. No public methods exist beyond the ones this contract knows about --
// catches silent additions (e.g. a reintroduced taskStream) that never got a
// route-level test written for them.
const declaredPublicMethods = [...aiApi.matchAll(/\n  ([a-zA-Z][a-zA-Z0-9]*)\(/g)]
  .map(([, name]) => name)
  .filter((name) => name !== "constructor" && name !== "openStream");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...routeMethods, ...helperMethods].sort(),
  "AiApi's public method set must match the domain contract's known method list " +
    "(add a new route/helper contract test when adding a method here)"
);

// 3. Every HTTP route method authenticates explicitly and targets the /ai
// base path -- either via client.request() directly or via the shared
// openStream() SSE opener. No route should silently skip stating its auth
// requirement.
const streamingRoutes = new Set([
  "generateSqlStream",
  "explainStream",
  "taskStream",
  "chatTurnStream",
]);
for (const name of routeMethods) {
  const start = aiApi.search(new RegExp(`\\n  ${name}\\(`));
  const openParen = aiApi.indexOf("(", start);
  const closeParen = findMatchingParen(aiApi, openParen);
  const openBrace = aiApi.indexOf("{", closeParen);
  const body = readBalancedBlock(aiApi, start, openBrace);
  if (streamingRoutes.has(name)) {
    assert.match(body, /this\.openStream\(/, `${name} routes through the shared SSE opener`);
  } else {
    assert.match(body, /this\.client\.request</, `${name} routes through client.request()`);
    assert.match(body, /auth:\s*(true|false)/, `${name} explicitly states its auth requirement`);
  }
  assert.ok(body.includes("${AI_BASE}"), `${name} targets the /ai base path`);
}

// 4. Every path-building call encodes its dynamic segments -- guards against a
// regression that would let a raw connection id break out of the URL path.
const pathBuilders = [...aiApi.matchAll(/`\$\{AI_BASE\}\/\$\{[^`]*\}[^`]*`/g)];
assert.ok(pathBuilders.length >= 6, "sanity: found the expected number of connection-scoped routes");
for (const [template] of pathBuilders) {
  assert.match(
    template,
    /encodeURIComponent\(/,
    `interpolated path template encodes its dynamic segment: ${template}`
  );
}

// 5. AiApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ AiApi \} from "\.\/ai\/ai";/);
assert.match(index, /ai: AiApi;/);
assert.match(index, /ai: new AiApi\(client\)/);
assert.match(index, /\n\s+AiApi,/);

// 6. Every request/response type referenced from ai.ts is actually declared
// in types.ts -- catches typos and dead imports going stale in either direction.
const importBlock = matchBlock(aiApi, /^import type \{\n {2}Ai/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}(Ai[A-Za-z]+),?$/gm)].map(
  ([, name]) => name
);
assert.ok(importedTypeNames.length >= 10, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by ai.ts is declared in types.ts`);
}

// 7. validateConnectionId() actually enforces UUID shape -- functional check,
// not a string match, since this is a real guard callers rely on before
// hitting the network.
{
  const uuidMatch = aiApi.match(/const UUID_PATTERN = (\/.*\/i);/);
  assert.ok(uuidMatch, "UUID_PATTERN is declared");
  const pattern = new Function(`return ${uuidMatch[1]};`)();
  assert.ok(pattern.test("123e4567-e89b-42d3-a456-426614174000"), "accepts a well-formed v4-ish UUID");
  assert.ok(!pattern.test("not-a-uuid"), "rejects an obviously malformed id");
  assert.ok(!pattern.test("123e4567-e89b-42d3-a456-42661417400"), "rejects a truncated UUID");
  assert.ok(!pattern.test("123e4567-e89b-42d3-a456-4266141740001"), "rejects an overlong UUID");
}

// 8. validateTaskRequest() enforces the safety/contract invariants the
// backend also enforces (read-only safety, required intent, sql context for
// query tasks). Extracts the real method body as a standalone function and
// executes it -- functional check against actual current logic, not a
// source-text match and not a hand-written re-implementation.
{
  const validateTaskRequest = extractMethodAsFunction(aiApi, "validateTaskRequest", "body");

  const base = {
    task: "table_explain",
    intent: "explain this table",
    safety: { mode: "read_only_assistant", allow_execution: false, allow_destructive_sql: false },
  };

  assert.equal(validateTaskRequest(base).valid, true, "a well-formed task request validates");

  assert.equal(
    validateTaskRequest({ ...base, contract_version: "ai.v2" }).valid,
    false,
    "rejects a contract_version other than ai.v1"
  );

  assert.equal(
    validateTaskRequest({ ...base, intent: "   " }).valid,
    false,
    "rejects a blank/whitespace-only intent"
  );

  assert.equal(
    validateTaskRequest({ ...base, safety: { ...base.safety, allow_execution: true } }).valid,
    false,
    "rejects allow_execution: true -- AI tasks must stay read-only"
  );

  assert.equal(
    validateTaskRequest({ ...base, safety: { ...base.safety, allow_destructive_sql: true } }).valid,
    false,
    "rejects allow_destructive_sql: true -- AI tasks must stay read-only"
  );

  assert.equal(
    validateTaskRequest({ ...base, safety: { ...base.safety, mode: "full_access" } }).valid,
    false,
    "rejects any safety.mode other than read_only_assistant"
  );

  assert.equal(
    validateTaskRequest({ ...base, task: "query_explain", context: {} }).valid,
    false,
    "rejects query_explain without context.sql"
  );
  assert.equal(
    validateTaskRequest({ ...base, task: "query_explain", context: { sql: "SELECT 1" } }).valid,
    true,
    "accepts query_explain when context.sql is present"
  );
  assert.equal(
    validateTaskRequest({ ...base, task: "query_optimize", context: { sql: "  " } }).valid,
    false,
    "rejects query_optimize when context.sql is blank"
  );
  assert.equal(
    validateTaskRequest({ ...base, task: "schema_assist", context: {} }).valid,
    true,
    "does not require sql context for non-query tasks"
  );
}

// 9. classifyFailure() maps every distinguishable status/detail combination to
// a distinct, sensible failure type. Extracts the real method body as a
// standalone function (wired to the real detailText()) and executes it --
// functional check against actual current logic.
{
  const { detailText } = await import(new URL("../src/lib/api/errors.ts", import.meta.url));
  const classifyFailure = extractMethodAsFunction(aiApi, "classifyFailure", "failure", { detailText });
  const failureOf = (status, detail) => ({
    ok: false,
    error: { error: "err", detail, status },
    meta: { status, headers: new Map(), contentType: "" },
  });

  assert.equal(classifyFailure(failureOf(400, "schema cache not ready")), "schema_cache_not_ready");
  assert.equal(classifyFailure(failureOf(400, "invalid sql")), "sql_validation_failed");
  assert.equal(classifyFailure(failureOf(401, "expired token")), "unauthorized");
  assert.equal(classifyFailure(failureOf(402, "no ai credit")), "payment_required");
  assert.equal(classifyFailure(failureOf(403, "insufficient privilege")), "insufficient_privileges");
  assert.equal(classifyFailure(failureOf(403, "not in workspace")), "workspace_forbidden");
  assert.equal(classifyFailure(failureOf(404, "no such connection")), "connection_not_found");
  assert.equal(classifyFailure(failureOf(409, "session limit reached")), "chat_session_limit");
  assert.equal(classifyFailure(failureOf(413, "too big")), "context_too_large");
  assert.equal(classifyFailure(failureOf(422, "bad payload")), "validation");
  assert.equal(classifyFailure(failureOf(429, "daily quota exhausted")), "quota_exhausted");
  assert.equal(classifyFailure(failureOf(429, "too many requests")), "rate_limited");
  assert.equal(classifyFailure(failureOf(502, "upstream")), "upstream_ai_error");
  assert.equal(classifyFailure(failureOf(503, "disabled")), "ai_unavailable");
  assert.equal(classifyFailure(failureOf(418, "teapot")), "unknown");
}

// 10. readAiSseStream() actually parses SSE frames into the typed events it
// claims to produce, including malformed-frame resilience -- functional
// check against the real generator, not a source-text match.
{
  const { readAiSseStream } = await import(new URL("../src/lib/api/ai/stream.ts", import.meta.url));
  const events = await collectEvents(
    fakeSseResponse([
      'data: {"type": "chunk", "text": "SELECT "}\n\n',
      'data: {"type": "chunk", "text": "1;"}\n\n',
      "data: not json at all\n\n",
      'data: {"type": "done"}\n\n',
    ])
  );
  assert.deepEqual(events[0], { type: "chunk", text: "SELECT " });
  assert.deepEqual(events[1], { type: "chunk", text: "1;" });
  assert.equal(events[2].type, "error", "a malformed JSON frame yields a structured error event, not a throw");
  assert.deepEqual(events[3], { type: "done" });
}
{
  const { readAiSseStream } = await import(new URL("../src/lib/api/ai/stream.ts", import.meta.url));
  const events = await collectEvents(
    fakeSseResponse(['data: {"type": "error", "error": "boom", "status": 429}\n\n'])
  );
  assert.deepEqual(events[0], { type: "error", error: "boom", status: 429 });
}
// ai.chat.v1 terminal envelope frame — the chat turn stream ends with a
// structured envelope carrying suggested_actions/confidence/warnings/safety.
// Missing fields default rather than throw, so a sparse frame is still typed.
{
  const events = await collectEvents(
    fakeSseResponse([
      'data: {"type": "chunk", "text": "the orders table"}\n\n',
      'data: {"type": "envelope", "suggested_actions": [], "confidence": {"level": "high", "reason": "grounded"}, "warnings": [], "safety": {"destructive_possible": false, "execution_performed": false}}\n\n',
      'data: {"type": "done"}\n\n',
    ])
  );
  assert.deepEqual(events[0], { type: "chunk", text: "the orders table" });
  assert.equal(events[1].type, "envelope", "an envelope frame parses into a typed envelope event");
  assert.equal(events[1].envelope.confidence.level, "high", "envelope carries the confidence block");
  assert.equal(events[1].envelope.safety.execution_performed, false, "chat never performs execution");
  assert.deepEqual(events[2], { type: "done" });
}
{
  const events = await collectEvents(
    fakeSseResponse(['data: {"type": "envelope"}\n\n'])
  );
  assert.equal(events[0].type, "envelope", "a fieldless envelope frame still yields an envelope event");
  assert.deepEqual(events[0].envelope.suggested_actions, [], "missing suggested_actions defaults to []");
  assert.deepEqual(events[0].envelope.warnings, [], "missing warnings defaults to []");
}

async function collectEvents(response) {
  const { readAiSseStream } = await import(new URL("../src/lib/api/ai/stream.ts", import.meta.url));
  const out = [];
  for await (const event of readAiSseStream(response)) out.push(event);
  return out;
}

function fakeSseResponse(chunks) {
  const encoder = new TextEncoder();
  let index = 0;
  return {
    body: {
      getReader() {
        return {
          async read() {
            if (index >= chunks.length) return { done: true, value: undefined };
            const value = encoder.encode(chunks[index]);
            index += 1;
            return { done: false, value };
          },
          releaseLock() {},
        };
      },
    },
  };
}

// ai.ts's class uses a TS constructor parameter property, which Node's
// strip-only TS support can't load. To functionally exercise real method
// logic (not a hand-written reimplementation) without a full TS toolchain,
// extract the method's source text and evaluate it as a standalone function,
// closing over any free variables (e.g. detailText, READ_ONLY_SAFETY) it references.
function extractMethodAsFunction(source, methodName, paramName, injected = {}) {
  const start = source.search(new RegExp(`\\n  ${methodName}\\(`));
  assert.notEqual(start, -1, `Missing method start: ${methodName}`);
  const openParen = source.indexOf("(", start);
  const closeParen = findMatchingParen(source, openParen);
  const openBrace = source.indexOf("{", closeParen);
  const body = readBalancedBlock(source, start, openBrace);
  const fnBody = body.slice(body.indexOf("{"));

  const readOnlySafetyMatch = source.match(/const READ_ONLY_SAFETY = ({[\s\S]*?}) as const;/);
  assert.ok(readOnlySafetyMatch, "READ_ONLY_SAFETY constant is declared in ai.ts");
  const READ_ONLY_SAFETY = new Function(`return ${readOnlySafetyMatch[1]};`)();

  const closureNames = ["READ_ONLY_SAFETY", ...Object.keys(injected)];
  const closureValues = [READ_ONLY_SAFETY, ...Object.values(injected)];
  const fn = new Function(...closureNames, paramName, fnBody);
  return (arg) => fn(...closureValues, arg);
}

// 11. Package.json wires up a script for every route plus the domain script,
// and the aggregate test:ai script runs all of them.
for (const name of routeMethods) {
  const slug = `ai-${kebab(name)}`;
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:ai"].includes(`npm run test:${slug}`),
    `test:ai runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:ai-domain"], "package.json registers test:ai-domain");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-domain"),
  "test:ai runs test:ai-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:ai"), "top-level test script runs test:ai");

function kebab(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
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
