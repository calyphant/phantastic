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
assertIncludes(docs, "## POST /checkout", "docs route heading");
assertIncludes(docs, "`product_type`", "docs product_type field");
assertIncludes(docs, "`product_code`", "docs product_code field");
assertIncludes(docs, "`currency`", "docs currency field");
assertIncludes(docs, "`redirect_url`", "docs redirect_url field");
assertIncludes(docs, "`workspace_id`", "docs workspace_id field");
assertIncludes(docs, "`idempotency_key`", "docs idempotency_key field");
assertIncludes(docs, "`payment_link`", "docs response payment_link");
assertIncludes(docs, "`tx_ref`", "docs response tx_ref");
assertIncludes(docs, "`purchase_intent_id`", "docs response purchase_intent_id");
assertIncludes(docs, "`checkout_intent_id`", "docs response checkout_intent_id");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "404", "docs 404 status");
assertIncludes(docs, "409", "docs 409 status");
assertIncludes(docs, "429", "docs 429 status");
assertIncludes(docs, "503", "docs 503 status");
assertIncludes(docs, "504", "docs 504 status");
assertIncludes(docs, "idempotency_key_required", "docs idempotency_key_required error");
assertIncludes(docs, "idempotency_conflict", "docs idempotency_conflict error");
assertIncludes(docs, "checkout_intent_not_reusable", "docs checkout_intent_not_reusable error");
assertIncludes(docs, "redirect_url_required", "docs redirect_url_required error");
assertIncludes(docs, "invalid_redirect_url", "docs invalid_redirect_url error");
assertIncludes(docs, "checkout_plan_unsupported", "docs checkout_plan_unsupported error");
assertIncludes(docs, "workspace_required", "docs workspace_required error");
assertIncludes(docs, "payment_provider_timeout", "docs payment_provider_timeout error");
assertIncludes(docs, "payment_provider_unavailable", "docs payment_provider_unavailable error");

// Types: BillingCheckoutRequest
assertIncludes(types, "export interface BillingCheckoutRequest", "types BillingCheckoutRequest");
assertIncludes(types, "product_type:", "types product_type");
assertIncludes(types, "product_code:", "types product_code");
assertIncludes(types, "currency: BillingCurrency", "types currency");
assertIncludes(docs, "`redirect_url`", "types redirect_url");
assertIncludes(types, "workspace_id:", "types workspace_id");
assertIncludes(types, "idempotency_key:", "types idempotency_key");

// Types: BillingCheckoutResponse
assertIncludes(types, "export interface BillingCheckoutResponse", "types BillingCheckoutResponse");
assertIncludes(types, "payment_link:", "types payment_link");
assertIncludes(types, "tx_ref:", "types tx_ref");
assertIncludes(types, "purchase_intent_id:", "types purchase_intent_id");
assertIncludes(types, "checkout_intent_id:", "types checkout_intent_id");
assertIncludes(types, "amount_minor:", "types amount_minor");
assertIncludes(types, "amount:", "types amount");
assertIncludes(types, "currency:", "types currency");
assertIncludes(types, "expires_at:", "types expires_at");

// Types: BillingFailureType
assertIncludes(types, "export type BillingFailureType", "types BillingFailureType");
assertIncludes(types, '"idempotency_key_required"', "types idempotency_key_required");
assertIncludes(types, '"idempotency_conflict"', "types idempotency_conflict");
assertIncludes(types, '"checkout_intent_not_reusable"', "types checkout_intent_not_reusable");
assertIncludes(types, '"checkout_intent_consumed"', "types checkout_intent_consumed");
assertIncludes(types, '"checkout_in_progress"', "types checkout_in_progress");
assertIncludes(types, '"redirect_url_required"', "types redirect_url_required");
assertIncludes(types, '"invalid_redirect_url"', "types invalid_redirect_url");
assertIncludes(types, '"checkout_plan_unsupported"', "types checkout_plan_unsupported");
assertIncludes(types, '"workspace_required"', "types workspace_required");
assertIncludes(types, '"payment_provider_timeout"', "types payment_provider_timeout");
assertIncludes(types, '"payment_provider_unavailable"', "types payment_provider_unavailable");
assertIncludes(types, '"rate_limited"', "types rate_limited");
assertIncludes(types, '"not_found"', "types not_found");

// BillingApi: createCheckout method
assertIncludes(billingApi, "createCheckout(body: BillingCheckoutRequest", "billingApi createCheckout");
assertIncludes(billingApi, '"POST",', "billingApi POST method");
assertIncludes(billingApi, '"/checkout"', "billingApi checkout URL");
assertIncludes(billingApi, "BillingCheckoutResponse", "billingApi BillingCheckoutResponse");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");
assertIncludes(billingApi, "signal?: AbortSignal", "billingApi signal param");

// BillingApi: classifyBillingFailure
assertIncludes(billingApi, "classifyBillingFailure(failure: ApiFailure)", "billingApi classifyBillingFailure");
assertIncludes(billingApi, 'failure.meta.status === 422', "billingApi 422 handling");
assertIncludes(billingApi, 'failure.meta.status === 400', "billingApi 400 handling");
assertIncludes(billingApi, 'failure.meta.status === 403', "billingApi 403 handling");
assertIncludes(billingApi, 'failure.meta.status === 404', "billingApi 404 handling");
assertIncludes(billingApi, 'failure.meta.status === 409', "billingApi 409 handling");
assertIncludes(billingApi, 'failure.meta.status === 429', "billingApi 429 handling");
assertIncludes(billingApi, 'failure.meta.status === 503', "billingApi 503 handling");
assertIncludes(billingApi, 'failure.meta.status === 504', "billingApi 504 handling");

console.log("Billing checkout contract is aligned.");