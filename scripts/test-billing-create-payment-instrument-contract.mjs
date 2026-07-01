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
assertIncludes(docs, "## POST /payment-instruments", "docs route heading");
assertIncludes(docs, "`idempotency_key`", "docs idempotency_key field");
assertIncludes(docs, "`provider`", "docs provider field");
assertIncludes(docs, "`provider_payment_method_id`", "docs provider_payment_method_id field");
assertIncludes(docs, "201", "docs 201 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "409", "docs 409 status");
assertIncludes(docs, "idempotency_conflict", "docs idempotency_conflict");
assertIncludes(docs, "card_fingerprint_owner_conflict", "docs card_fingerprint_owner_conflict");
assertIncludes(docs, "card_fingerprint_payload_conflict", "docs card_fingerprint_payload_conflict");

// Types: BillingPaymentInstrumentRequest
assertIncludes(types, "export interface BillingPaymentInstrumentRequest", "types BillingPaymentInstrumentRequest");
assertIncludes(types, "idempotency_key:", "types idempotency_key");
assertIncludes(types, "provider:", "types provider");
assertIncludes(types, "provider_payment_method_id?:", "types provider_payment_method_id");

// Types: BillingPaymentInstrument
assertIncludes(types, "export interface BillingPaymentInstrument", "types BillingPaymentInstrument");
assertIncludes(types, "id:", "types id");
assertIncludes(types, "provider:", "types provider");
assertIncludes(types, "last4?:", "types last4");
assertIncludes(types, "exp_month:", "types exp_month");
assertIncludes(types, "exp_year:", "types exp_year");
assertIncludes(types, "instrument_type:", "types instrument_type");
assertIncludes(types, "provider_card_fingerprint?:", "types provider_card_fingerprint");

// Types: BillingProvider
assertIncludes(types, "export type BillingProvider", "types BillingProvider");
assertIncludes(types, '"flutterwave"', "types flutterwave");

// Types: BillingPaymentInstrumentType
assertIncludes(types, "export type BillingPaymentInstrumentType", "types BillingPaymentInstrumentType");
assertIncludes(types, '"card"', "types card");
assertIncludes(types, '"bank"', "types bank");
assertIncludes(types, '"wallet"', "types wallet");

// BillingApi: createPaymentInstrument method
assertIncludes(billingApi, "createPaymentInstrument(", "billingApi createPaymentInstrument");
assertIncludes(billingApi, "BillingPaymentInstrumentRequest", "billingApi BillingPaymentInstrumentRequest");
assertIncludes(billingApi, "BillingPaymentInstrument", "billingApi BillingPaymentInstrument");
assertIncludes(billingApi, "payment-instruments", "billingApi payment-instruments URL");
assertIncludes(billingApi, '"POST",', "billingApi POST");
assertIncludes(billingApi, "[201]", "billingApi expectedStatuses 201");

console.log("Billing create-payment-instrument contract is aligned.");