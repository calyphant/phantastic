import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const billingApi = readFileSync("src/lib/api/platform/billing.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BillingApi#listProducts: verifies the method is a
// public route (bypasses authed()/token plumbing entirely), hits the right
// URL, and does not send a body -- independent of how billing.md happens to
// word it.

const method = matchMethodBlock(billingApi, /\n  listProducts\(/);

assert.match(method, /this\.client\.request<BillingProduct\[\]>\(/, "listProducts delegates directly to client.request()");
assert.doesNotMatch(method, /this\.authed/, "listProducts does not route through authed() (public route, no token)");
assert.match(method, /`\$\{BILLING_BASE\}\/products`/, "listProducts uses expected path template");
assert.doesNotMatch(method, /\bbody\b/, "listProducts does not send a body it has no business sending");
assert.doesNotMatch(method, /\btoken\b/, "listProducts does not accept or forward a token param (public route)");

const signature = matchDeclaration(billingApi, /\n {2}listProducts\(/);
assert.match(signature, /signal\?:\s*AbortSignal/, "listProducts accepts only an optional AbortSignal");
assert.doesNotMatch(signature, /token/, "listProducts signature has no token parameter");

assert.ok(
  packageJson.scripts["test:billing-list-products"],
  "package.json registers test:billing-list-products"
);
assert.ok(packageJson.scripts["test:billing"], "package.json includes aggregate test:billing script");
assert.ok(
  packageJson.scripts["test:billing"].includes("npm run test:billing-list-products"),
  "test:billing runs test:billing-list-products"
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
