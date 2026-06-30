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
assertIncludes(docs, "## POST /purchase-intents", "docs route heading");
assertIncludes(docs, "`product_type`", "docs product_type field");
assertIncludes(docs, "`product_code`", "docs product_code field");
assertIncludes(docs, "`currency`", "docs currency field");
assertIncludes(docs, "`workspace_id`", "docs workspace_id field");
assertIncludes(docs, "`idempotency_key`", "docs idempotency_key field");
assertIncludes(docs, "201", "docs 201 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "409", "docs 409 status");
assertIncludes(docs, "idempotency_conflict", "docs idempotency_conflict");
assertIncludes(docs, "intent_not_reusable", "docs intent_not_reusable");

// Types: BillingPurchaseIntentRequest
assertIncludes(types, "export interface BillingPurchaseIntentRequest", "types BillingPurchaseIntentRequest");
assertIncludes(types, "product_type: BillingProductType", "types product_type");
assertIncludes(types, "product_code:", "types product_code");
assertIncludes(types, "currency:", "types currency");
assertIncludes(types, "workspace_id:", "types workspace_id");
assertIncludes(types, "idempotency_key:", "types idempotency_key");

// Types: BillingPurchaseIntent
assertIncludes(types, "export interface BillingPurchaseIntent", "types BillingPurchaseIntent");
assertIncludes(types, "id:", "types id");
assertIncludes(types, "status:", "types status");
assertIncludes(types, "BillingPurchaseIntentStatus", "types BillingPurchaseIntentStatus");
assertIncludes(types, "expected_amount_minor:", "types expected_amount_minor");
assertIncludes(types, "paid_at:", "types paid_at");

// Types: BillingPurchaseIntentStatus
assertIncludes(types, "export type BillingPurchaseIntentStatus", "types BillingPurchaseIntentStatus");
assertIncludes(types, '"pending"', "types pending");
assertIncludes(types, '"checkout_created"', "types checkout_created");
assertIncludes(types, '"consumed"', "types consumed");
assertIncludes(types, '"cancelled"', "types cancelled");
assertIncludes(types, '"expired"', "types expired");

// BillingApi: createPurchaseIntent method
assertIncludes(billingApi, "createPurchaseIntent(", "billingApi createPurchaseIntent");
assertIncludes(billingApi, "BillingPurchaseIntentRequest", "billingApi BillingPurchaseIntentRequest");
assertIncludes(billingApi, "BillingPurchaseIntent", "billingApi BillingPurchaseIntent");
assertIncludes(billingApi, "/purchase-intents", "billingApi purchase-intents URL");
assertIncludes(billingApi, '"POST",', "billingApi POST");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing create-purchase-intent contract is aligned.");