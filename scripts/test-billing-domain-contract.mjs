import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const billingApi = readFileSync("src/lib/api/platform/billing.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Billing API surface. This does not
// reference src/docs/api/billing.md on purpose: the doc is a fragile, hand
// maintained artifact and must not be a source of truth for whether the
// implementation itself is internally consistent and wired up correctly.

const routeMethods = [
  "createCheckout",
  "listProducts",
  "getProduct",
  "listPlans",
  "createPurchaseIntent",
  "getPurchaseIntent",
  "listWorkspacePurchaseIntents",
  "createPaymentInstrument",
  "listPaymentInstruments",
  "getPaymentInstrument",
  "deletePaymentInstrument",
  "listWorkspacePayments",
  "getWorkspacePayment",
  "listWorkspaceInvoices",
  "getWorkspaceInvoice",
  "getWorkspaceInvoicePdf",
  "getWorkspaceSubscription",
  "cancelWorkspaceSubscription",
  "resumeWorkspaceSubscription",
  "downgradeWorkspaceSubscription",
  "upgradeWorkspaceSubscription",
  "getWorkspaceSlots",
  "createWorkspaceSlotCheckout",
  "listWorkspaceSlotLedger",
  "getAiCredits",
  "createAiCreditsRefillCheckout",
  "listAiCreditGrants",
  "listAiCreditUsage",
  "authorizeCheckout",
  "getInvoice",
  "getInvoicePdf",
  "getPersonalBillingAccount",
  "getWorkspaceBillingAccount",
  "listInvoices",
  "updatePersonalBillingAccount",
  "updateWorkspaceBillingAccount",
];

// Public routes intentionally bypass authed() -- they carry no bearer token
// because the backend serves them unauthenticated (catalog/plan data).
const publicRouteMethods = ["listProducts", "getProduct", "listPlans"];
const authedRouteMethods = routeMethods.filter((name) => !publicRouteMethods.includes(name));

const classifierMethods = [
  "classifyBillingFailure",
  "classifyGetProductFailure",
  "classifySubscriptionChangeFailure",
];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = billingApi.match(new RegExp(`\\n  ${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `BillingApi#${name} is defined exactly once`);
}

// 2. Every classifier method actually exists on the class, exactly once.
for (const name of classifierMethods) {
  const occurrences = billingApi.match(new RegExp(`\\n  ${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `BillingApi#${name} is defined exactly once`);
}

// 3. No public methods exist beyond the routes + classifiers this contract
// knows about -- catches silent additions that never got a route-level test.
const declaredPublicMethods = [
  ...billingApi.matchAll(/\n  ([a-zA-Z][a-zA-Z0-9]*)\(/g),
].map(([, name]) => name).filter((name) => name !== "authed" && name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...routeMethods, ...classifierMethods].sort(),
  "BillingApi's public method set must match the domain contract's known route/classifier list " +
    "(add a new route contract test when adding a method here)"
);

// 4. Every authed route method delegates through the shared `authed` helper --
// this is what guarantees the /billing base path, bearer auth wiring, and
// consistent error handling apply uniformly across the domain.
for (const name of authedRouteMethods) {
  const body = matchMethodBlock(billingApi, new RegExp(`\\n  ${name}\\(`));
  assert.match(body, /this\.authed(?:<[^>]*>)?\(/, `${name} routes through authed()`);
}

// 5. Public (unauthenticated) routes deliberately do NOT go through authed()
// and do NOT accept a token param -- catches a public catalog route
// accidentally being wired up to require auth, or a token silently leaking
// into a route that should be callable pre-login.
for (const name of publicRouteMethods) {
  const body = matchMethodBlock(billingApi, new RegExp(`\\n  ${name}\\(`));
  assert.match(body, /toApiResult\(/, `${name} routes through the generated client (toApiResult)`);
  assert.doesNotMatch(body, /this\.authed/, `${name} is a public route and must not use authed()`);

  const signature = matchDeclaration(billingApi, new RegExp(`\\n  ${name}\\(`));
  assert.doesNotMatch(signature, /token/, `${name} signature has no token parameter (public route)`);
}

// 6. The shared authed() helper enforces the domain-wide invariants: fixed
// base path, default-200 success, bearer token pass-through.
const authed = matchMethodBlock(billingApi, /  private authed<T>\(/);
assert.match(billingApi, /const BILLING_BASE = "\/billing";/, "BILLING_BASE is declared as /billing");
assert.match(authed, /method: "GET" \| "POST" \| "PATCH" \| "DELETE"/, "authed() enumerates its allowed verbs");
assert.match(authed, /expectedStatuses: readonly number\[\] = \[200\]/, "authed() defaults to [200] success");
assert.match(authed, /token,\s*\n\s*auth: token === undefined/, "authed() defers to the ambient token when none is passed explicitly");
assert.match(authed, /return this\.client\.request<T>\(`\$\{BILLING_BASE\}\$\{path\}`/, "authed() always targets the /billing base path");

// 7. Every path-building call encodes its dynamic segments -- guards against a
// regression that would let a raw id/slug break out of the URL path.
const pathBuilders = [
  ...billingApi.matchAll(/`\/[a-zA-Z0-9/_-]*\$\{([a-zA-Z]+)\}[^`]*`/g),
];
for (const [template] of pathBuilders) {
  if (template.includes("query(")) {
    // query(params) is not a path segment -- skip the trailing query-string
    // interpolation check for templates that only encode earlier segments.
  }
  assert.match(
    template,
    /encodeURIComponent\(/,
    `interpolated path template encodes its dynamic segment: ${template}`
  );
}

// 8. No route hand-rolls a query string outside the shared query() helper --
// the only place allowed to build "?key=value" is query() itself.
for (const name of routeMethods) {
  const body = matchMethodBlock(billingApi, new RegExp(`\\n  ${name}\\(`));
  const rawQuestionMark = body.match(/`[^`]*\?[^$][^`]*`/);
  assert.equal(rawQuestionMark, null, `${name} does not hand-roll a query string outside query()`);
}
const queryFn = matchMethodBlock(billingApi, /\nfunction query\(/);
assert.match(queryFn, /value !== undefined && value !== null/, "query() skips undefined/null values");
assert.match(queryFn, /new URLSearchParams\(\)/, "query() builds via URLSearchParams");

// 9. Mutating routes (POST/DELETE) declare their verb explicitly; read routes
// (GET) never override the default. Catches a copy-paste where a write route
// keeps a read route's verb, or vice versa.
const readRoutes = [
  "listProducts",
  "getProduct",
  "listPlans",
  "getPurchaseIntent",
  "listWorkspacePurchaseIntents",
  "listPaymentInstruments",
  "getPaymentInstrument",
  "listWorkspacePayments",
  "getWorkspacePayment",
  "listWorkspaceInvoices",
  "getWorkspaceInvoice",
  "getWorkspaceInvoicePdf",
  "getWorkspaceSubscription",
  "getWorkspaceSlots",
  "listWorkspaceSlotLedger",
  "getAiCredits",
  "listAiCreditGrants",
  "listAiCreditUsage",
  "getInvoice",
  "getInvoicePdf",
  "listInvoices",
  "getPersonalBillingAccount",
  "getWorkspaceBillingAccount",
];
const writeRoutes = [
  "createCheckout",
  "authorizeCheckout",
  "updatePersonalBillingAccount",
  "updateWorkspaceBillingAccount",
  "createPurchaseIntent",
  "createPaymentInstrument",
  "deletePaymentInstrument",
  "cancelWorkspaceSubscription",
  "resumeWorkspaceSubscription",
  "downgradeWorkspaceSubscription",
  "upgradeWorkspaceSubscription",
  "createWorkspaceSlotCheckout",
  "createAiCreditsRefillCheckout",
];
assert.deepEqual(
  [...readRoutes, ...writeRoutes].sort(),
  [...routeMethods].sort(),
  "read/write route partition covers every known route exactly once"
);
for (const name of readRoutes.filter((n) => authedRouteMethods.includes(n))) {
  const body = matchMethodBlock(billingApi, new RegExp(`\\n  ${name}\\(`));
  assert.doesNotMatch(body, /"(POST|PATCH|DELETE)"/, `${name} is a read route and must not declare a mutating verb`);
}
for (const name of writeRoutes) {
  const body = matchMethodBlock(billingApi, new RegExp(`\\n  ${name}\\(`));
  assert.match(body, /"(POST|PATCH|DELETE)"/, `${name} is a write route and must declare its verb explicitly`);
}

// 10. createPaymentInstrument and deletePaymentInstrument declare a
// non-default success status explicitly (201/204) -- catches a regression
// where these silently fall back to authed()'s default [200].
const createInstrumentBody = matchMethodBlock(billingApi, /\n  createPaymentInstrument\(/);
assert.match(createInstrumentBody, /\[201\]/, "createPaymentInstrument declares [201] as its success status");
const deleteInstrumentBody = matchMethodBlock(billingApi, /\n  deletePaymentInstrument\(/);
assert.match(deleteInstrumentBody, /\[204\]/, "deletePaymentInstrument declares [204] as its success status");

// 11. BillingApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ BillingApi \} from "\.\/platform\/billing";/);
assert.match(index, /billing: BillingApi;/);
assert.match(index, /billing: new BillingApi\(client\)/);
assert.match(index, /\n\s+BillingApi,/);

// 12. Every request/response type referenced from billing.ts is actually
// declared in types.ts -- catches typos and dead imports going stale in
// either direction.
const importBlock = matchBlock(billingApi, /^import type \{\n {2}ApiResult,\n {2}Billing/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}(Billing[A-Za-z]+),?$/gm)].map(
  ([, name]) => name
);
assert.ok(importedTypeNames.length >= 20, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by billing.ts is declared in types.ts`);
}

// 13. Every BillingErrorCode value that classifyBillingFailure checks for is
// actually a member of the BillingErrorCode union -- catches a classifier
// branch checking for a code that was renamed or removed from the type.
const errorCodeUnion = matchDeclaration(types, /export type BillingErrorCode =/);
const declaredErrorCodes = new Set(
  [...errorCodeUnion.matchAll(/"([a-zA-Z_]+)"/g)].map(([, code]) => code)
);
const classifyBillingFailureBody = matchMethodBlock(billingApi, /\n  classifyBillingFailure\(/);
const checkedCodesInClassifier = [
  ...classifyBillingFailureBody.matchAll(/code === "([a-zA-Z_]+)"/g),
].map(([, code]) => code);
assert.ok(checkedCodesInClassifier.length >= 15, "sanity: classifyBillingFailure checks a substantial number of codes");
for (const code of checkedCodesInClassifier) {
  assert.ok(
    declaredErrorCodes.has(code),
    `classifyBillingFailure checks for "${code}", which must be a member of BillingErrorCode`
  );
}

// 14. Every value classifyBillingFailure can return is a member of
// BillingFailureType -- catches a classifier returning a string literal that
// was never added to the return-type union (a silent type hole because the
// method body isn't type-checked against string literals structurally).
const failureTypeUnion = matchDeclaration(types, /export type BillingFailureType =/);
const declaredFailureTypes = new Set(
  [...failureTypeUnion.matchAll(/"([a-zA-Z_]+)"/g)].map(([, value]) => value)
);
const returnedValuesInClassifier = [
  ...classifyBillingFailureBody.matchAll(/return "([a-zA-Z_]+)"/g),
].map(([, value]) => value);
assert.ok(returnedValuesInClassifier.length >= 15, "sanity: classifyBillingFailure returns a substantial number of distinct values");
for (const value of returnedValuesInClassifier) {
  assert.ok(
    declaredFailureTypes.has(value),
    `classifyBillingFailure returns "${value}", which must be a member of BillingFailureType`
  );
}

// 15. classifyGetProductFailure and classifySubscriptionChangeFailure follow
// the same discipline: every returned value is a member of their respective
// declared return-type unions.
const getProductFailureUnion = matchDeclaration(types, /export type BillingGetProductFailureType =/);
const declaredGetProductFailureTypes = new Set(
  [...getProductFailureUnion.matchAll(/"([a-zA-Z_]+)"/g)].map(([, value]) => value)
);
const classifyGetProductFailureBody = matchMethodBlock(billingApi, /\n  classifyGetProductFailure\(/);
for (const [, value] of classifyGetProductFailureBody.matchAll(/return "([a-zA-Z_]+)"/g)) {
  assert.ok(
    declaredGetProductFailureTypes.has(value),
    `classifyGetProductFailure returns "${value}", which must be a member of BillingGetProductFailureType`
  );
}

const subscriptionChangeFailureUnion = matchDeclaration(
  types,
  /export type BillingSubscriptionChangeFailureType =/
);
const declaredSubscriptionChangeFailureTypes = new Set(
  [...subscriptionChangeFailureUnion.matchAll(/"([a-zA-Z_]+)"/g)].map(([, value]) => value)
);
const classifySubscriptionChangeFailureBody = matchMethodBlock(
  billingApi,
  /\n  classifySubscriptionChangeFailure\(/
);
for (const [, value] of classifySubscriptionChangeFailureBody.matchAll(/return "([a-zA-Z_]+)"/g)) {
  assert.ok(
    declaredSubscriptionChangeFailureTypes.has(value),
    `classifySubscriptionChangeFailure returns "${value}", which must be a member of BillingSubscriptionChangeFailureType`
  );
}

// 16. classifyBillingFailure never returns the same failure type from two
// different HTTP status branches in a way that collapses distinguishable
// server states -- specifically, every code-driven branch (400/404/409/503)
// must return a distinct value per matched code (no two `if (code === ...)`
// lines in the same branch returning the same string), which would make one
// of the two checks dead.
const statusBranchBodies = [...classifyBillingFailureBody.matchAll(
  /if \(failure\.meta\.status === \d+\) \{([\s\S]*?)\n {4}\}/g
)].map(([, body]) => body);
for (const branchBody of statusBranchBodies) {
  const returns = [...branchBody.matchAll(/return "([a-zA-Z_]+)"/g)].map(([, v]) => v);
  const uniqueReturns = new Set(returns);
  assert.equal(
    returns.length,
    uniqueReturns.size,
    `a status branch in classifyBillingFailure returns the same value from two different code checks (dead branch): ${returns.join(", ")}`
  );
}

// 17. Core Billing enum-like unions in types.ts stay internally consistent --
// catches a status/currency value being added in the type but never handled
// anywhere, or a stale value lingering after a backend rename.
const currencyUnion = matchDeclaration(types, /export type BillingCurrency =/);
for (const currency of ["USD", "NGN"]) {
  assert.match(currencyUnion, new RegExp(`"${currency}"`), `BillingCurrency includes "${currency}"`);
}

const productTypeUnion = matchDeclaration(types, /export type BillingProductType =/);
for (const productType of ["subscription", "workspace_slot", "ai_refill"]) {
  assert.match(productTypeUnion, new RegExp(`"${productType}"`), `BillingProductType includes "${productType}"`);
}

const purchaseIntentStatusUnion = matchDeclaration(types, /export type BillingPurchaseIntentStatus =/);
for (const status of [
  "pending",
  "checkout_created",
  "checkout_failed",
  "consumed",
  "cancelled",
  "expired",
  "failed",
]) {
  assert.match(
    purchaseIntentStatusUnion,
    new RegExp(`"${status}"`),
    `BillingPurchaseIntentStatus includes "${status}"`
  );
}

const subscriptionStatusUnion = matchDeclaration(types, /export type BillingSubscriptionStatus =/);
for (const status of ["active", "past_due", "grace_period", "cancelled", "expired", "explorer"]) {
  assert.match(subscriptionStatusUnion, new RegExp(`"${status}"`), `BillingSubscriptionStatus includes "${status}"`);
}

const riskStatusUnion = matchDeclaration(types, /export type BillingInstrumentRiskStatus =/);
for (const status of ["unreviewed", "approved", "blocked", "requires_review"]) {
  assert.match(riskStatusUnion, new RegExp(`"${status}"`), `BillingInstrumentRiskStatus includes "${status}"`);
}

// 18. Package.json wires up a script for every route plus the domain script,
// and the aggregate test:billing script runs all of them.
// Covered by behaviour tests in src/lib/api/route-paths.test.ts (verb, path, query and body through a
// fake fetch) instead of a source-matching script of their own.
const routeTestMethods = ["authorizeCheckout", "getInvoice", "getInvoicePdf", "listInvoices", "getPersonalBillingAccount", "updatePersonalBillingAccount", "getWorkspaceBillingAccount", "updateWorkspaceBillingAccount"];
// The public catalogue reads go through the generated client; src/lib/api/transport.test.ts covers them.
for (const name of routeMethods.filter((n) => !publicRouteMethods.includes(n) && !routeTestMethods.includes(n))) {
  const slug = `billing-${kebab(name)}`;
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:billing"].includes(`npm run test:${slug}`),
    `test:billing runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:billing-domain"], "package.json registers test:billing-domain");
assert.ok(
  packageJson.scripts["test:billing"].includes("npm run test:billing-domain"),
  "test:billing runs test:billing-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:billing"), "top-level test script runs test:billing");

function kebab(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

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

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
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
