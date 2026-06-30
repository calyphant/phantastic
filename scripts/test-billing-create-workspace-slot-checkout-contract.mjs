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
assertIncludes(docs, "## POST /workspace-slots/checkout", "docs route heading");
assertIncludes(docs, "`idempotency_key`", "docs idempotency_key field");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "403", "docs 403 status");
assertIncludes(docs, "409", "docs 409 status");
assertIncludes(docs, "429", "docs 429 status");
assertIncludes(docs, "checkout_in_progress", "docs checkout_in_progress");

// Types: BillingWorkspaceSlotCheckoutRequest
assertIncludes(types, "export interface BillingWorkspaceSlotCheckoutRequest", "types BillingWorkspaceSlotCheckoutRequest");
assertIncludes(types, "idempotency_key:", "types idempotency_key");
assertIncludes(types, "quantity:", "types quantity");

// BillingApi: createWorkspaceSlotCheckout method
assertIncludes(billingApi, "createWorkspaceSlotCheckout(", "billingApi createWorkspaceSlotCheckout");
assertIncludes(billingApi, "BillingWorkspaceSlotCheckoutRequest", "billingApi BillingWorkspaceSlotCheckoutRequest");
assertIncludes(billingApi, "BillingCheckoutResponse", "billingApi BillingCheckoutResponse");
assertIncludes(billingApi, "workspace-slots/checkout", "billingApi checkout URL");
assertIncludes(billingApi, '"POST",', "billingApi POST");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing create-workspace-slot-checkout contract is aligned.");