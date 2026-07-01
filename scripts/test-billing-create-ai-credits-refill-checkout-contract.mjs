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
assertIncludes(docs, "## POST /workspace/{workspace_id}/ai-credits/refills/checkout", "docs route heading");
assertIncludes(docs, "`idempotency_key`", "docs idempotency_key field");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "403", "docs 403 status");
assertIncludes(docs, "404", "docs 404 status");
assertIncludes(docs, "409", "docs 409 status");
assertIncludes(docs, "idempotency_key_required", "docs idempotency_key_required");

// Types: BillingAiRefillCheckoutRequest
assertIncludes(types, "export interface BillingAiRefillCheckoutRequest", "types BillingAiRefillCheckoutRequest");
assertIncludes(types, "idempotency_key:", "types idempotency_key");
assertIncludes(types, "quantity:", "types quantity");

// BillingApi: createAiCreditsRefillCheckout method
assertIncludes(billingApi, "createAiCreditsRefillCheckout(", "billingApi createAiCreditsRefillCheckout");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "BillingAiRefillCheckoutRequest", "billingApi BillingAiRefillCheckoutRequest");
assertIncludes(billingApi, "BillingCheckoutResponse", "billingApi BillingCheckoutResponse");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/ai-credits/refills/checkout", "billingApi refill checkout URL");
assertIncludes(billingApi, '"POST",', "billingApi POST");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing create-ai-credits-refill-checkout contract is aligned.");