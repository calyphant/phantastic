import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MigrationsApi#list: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct expected status(es), correct auth wiring -- independent
// of src/docs/api/migrations.md, which is fragile and not the source of truth.

const occurrences = migrationsApi.match(/\n {2}list\(/g) ?? [];
assert.equal(occurrences.length, 1, "MigrationsApi#list is defined exactly once");

const method = matchMethodBlock(migrationsApi, /\n {2}list\(/);

assert.match(method, /this\.client\.request</, "list routes through this.client.request");
assert.ok(method.includes("`${MIGRATIONS_BASE}/${connectionId}${query(params)}`"), "list builds its path exactly as `${MIGRATIONS_BASE}/${connectionId}${query(params)}`");
assert.doesNotMatch(method, /method:\s*"(POST|PATCH|PUT|DELETE)"/, "list issues GET (no explicit method override)");
assert.doesNotMatch(method, /expectedStatuses:\s*\[/, "list does not override expectedStatuses, so it defaults to [200]");
assert.match(method, /query\(/, "list builds its query string via the shared query() helper");
assert.doesNotMatch(method, /\bbody\b/, "list sends no request body");
assert.match(method, /token,\s*auth:\s*true/, "list forwards token and sets auth: true");
assert.match(method, /params:\s*ListMigrationsParams\s*=\s*\{\}/, "list accepts a ListMigrationsParams argument, defaulting to {}");

// ListMigrationsParams.table_name scopes the timeline to migrations affecting
// a specific table (matched server-side against affected_objects, with a
// SQL-scan fallback for legacy records) -- list() must forward it like any
// other param via the shared query() helper rather than special-casing it,
// since query() already drops undefined/null/empty-string values generically.
const paramsDecl = matchBlock(types, /export interface ListMigrationsParams\b/);
assert.match(paramsDecl, /applied\??:\s*boolean/, "ListMigrationsParams declares applied");
assert.match(paramsDecl, /limit\??:\s*number/, "ListMigrationsParams declares limit");
assert.match(paramsDecl, /offset\??:\s*number/, "ListMigrationsParams declares offset");
assert.match(paramsDecl, /table_name\??:\s*string/, "ListMigrationsParams declares table_name");
assert.doesNotMatch(method, /table_name/, "list() does not special-case table_name -- it must flow through query(params) like every other field");

// query() itself (the module-level helper list() delegates to) must
// generically forward any key it's given, including table_name, and must
// still drop undefined/null/empty-string values -- functional check against
// the real helper, not a source-text match.
{
  const query = extractFunctionAsFunction(migrationsApi, "query", "params");
  assert.equal(query({ table_name: "orders", limit: 20 }), "?table_name=orders&limit=20", "query() forwards table_name alongside other params");
  assert.equal(query({ table_name: undefined }), "", "query() drops an undefined table_name");
  assert.equal(query({ table_name: "" }), "", "query() drops an empty-string table_name");
}

assert.ok(packageJson.scripts["test:migrations-list"], "package.json registers test:migrations-list");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-list"),
  "test:migrations runs test:migrations-list"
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

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  return readBalancedBlock(source, start, open);
}

// query() is a top-level function (not a class method), so it can be
// extracted and executed directly as real source text -- no TS-only syntax
// (constructor property shorthand etc.) stands in the way here.
function extractFunctionAsFunction(source, functionName, paramName) {
  const start = source.search(new RegExp(`\\nfunction ${functionName}\\(`));
  assert.notEqual(start, -1, `Missing function start: ${functionName}`);
  const openParen = source.indexOf("(", start);
  const closeParen = findMatchingParen(source, openParen);
  const openBrace = source.indexOf("{", closeParen);
  const body = readBalancedBlock(source, start, openBrace);
  const fnBody = body.slice(body.indexOf("{"));
  return new Function(paramName, fnBody);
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

