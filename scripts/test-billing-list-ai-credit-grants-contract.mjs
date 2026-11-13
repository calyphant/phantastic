import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const billingApi = readFileSync("src/lib/api/platform/billing.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BillingApi#listAiCreditGrants: verifies the method issues
// the right HTTP verb, hits the right URL template, and delegates through
// authed() with the right status/body expectations -- independent of how
// billing.md happens to word it (the doc is fragile and not the source of
// truth for this).

const method = matchMethodBlock(billingApi, /\n  listAiCreditGrants\(/);

assert.match(method, /this\.authed<BillingAiCreditGrantsResponse>\(/, "listAiCreditGrants delegates to authed()");
assert.match(method, /\`\/workspace\/\$\{encodeURIComponent\(workspaceId\)\}\/ai-credits\/grants\$\{query\(params\)\}\`/, "listAiCreditGrants uses expected path template with workspaceId percent-encoded and a query string");
assert.match(method, /"GET"/, "listAiCreditGrants issues GET");
assert.doesNotMatch(method, /,\s*body\s*[,)]/, "listAiCreditGrants does not send a body it has no business sending");
assert.doesNotMatch(method, /\[\s*(?:201|204|202)\s*\]/, "listAiCreditGrants does not silently accept a non-200 status as success (relies on authed()'s default [200])");
const paramsDefault = matchDeclaration(billingApi, /\n {4}params: BillingCursorPaginationParams/);
assert.match(paramsDefault, /=\s*\{\}/, "listAiCreditGrants defaults params to an empty object");

assert.ok(
  packageJson.scripts["test:billing-list-ai-credit-grants"],
  "package.json registers test:billing-list-ai-credit-grants"
);
assert.ok(packageJson.scripts["test:billing"], "package.json includes aggregate test:billing script");
assert.ok(
  packageJson.scripts["test:billing"].includes("npm run test:billing-list-ai-credit-grants"),
  "test:billing runs test:billing-list-ai-credit-grants"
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

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  return source.slice(start, closeParenIndex + 1);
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
