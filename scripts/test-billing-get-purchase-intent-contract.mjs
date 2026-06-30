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
assertIncludes(docs, "## GET /purchase-intents/{intent_id}", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "404", "docs 404 status");

// BillingApi: getPurchaseIntent method
assertIncludes(billingApi, "getPurchaseIntent(intentId: string", "billingApi getPurchaseIntent");
assertIncludes(billingApi, "BillingPurchaseIntent", "billingApi BillingPurchaseIntent");
assertIncludes(billingApi, "purchase-intents/${encodeURIComponent(intentId)}", "billingApi intent URL");
assertIncludes(billingApi, 'method: "GET"', "billingApi GET");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing get-purchase-intent contract is aligned.");