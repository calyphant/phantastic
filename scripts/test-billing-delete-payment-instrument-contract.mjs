import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const billingApi = readFileSync("src/lib/api/platform/billing.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BillingApi#deletePaymentInstrument: verifies the method issues
// the right HTTP verb, hits the right URL template, and delegates through
// authed() with the right status/body expectations -- independent of how
// billing.md happens to word it (the doc is fragile and not the source of
// truth for this).

const method = matchMethodBlock(billingApi, /\n  deletePaymentInstrument\(/);

assert.match(method, /this\.authed<void>\(/, "deletePaymentInstrument delegates to authed()");
assert.match(method, /\`\/payment-instruments\/\$\{encodeURIComponent\(instrumentId\)\}\`/, "deletePaymentInstrument uses expected path template with instrumentId percent-encoded");
assert.match(method, /"DELETE"/, "deletePaymentInstrument issues DELETE");
assert.doesNotMatch(method, /,\s*body\s*[,)]/, "deletePaymentInstrument does not send a body it has no business sending");
assert.match(method, /\[204\]/, "deletePaymentInstrument declares expectedStatuses [204]");


assert.ok(
  packageJson.scripts["test:billing-delete-payment-instrument"],
  "package.json registers test:billing-delete-payment-instrument"
);
assert.ok(packageJson.scripts["test:billing"], "package.json includes aggregate test:billing script");
assert.ok(
  packageJson.scripts["test:billing"].includes("npm run test:billing-delete-payment-instrument"),
  "test:billing runs test:billing-delete-payment-instrument"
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
