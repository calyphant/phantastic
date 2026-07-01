import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

const docs = read("src/docs/api/billing.md");
const billingApi = read("src/lib/api/platform/billing.ts");
const types = read("src/lib/api/types.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include ${needle}`);
}

// Docs: Route exists
assertIncludes(docs, "## GET /payment-instruments", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");

// BillingApi: listPaymentInstruments method
assertIncludes(billingApi, "listPaymentInstruments(", "billingApi listPaymentInstruments");
assertIncludes(billingApi, "BillingPaymentInstrument[]", "billingApi BillingPaymentInstrument array");
assertIncludes(billingApi, "payment-instruments", "billingApi payment-instruments URL");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing list-payment-instruments contract is aligned.");