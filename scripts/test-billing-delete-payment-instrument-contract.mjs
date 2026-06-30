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
assertIncludes(docs, "## DELETE /payment-instruments/{instrument_id}", "docs route heading");
assertIncludes(docs, "204", "docs 204 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "404", "docs 404 status");
assertIncludes(docs, "409", "docs 409 status");
assertIncludes(docs, "instrument_has_payment_history", "docs instrument_has_payment_history");
assertIncludes(docs, "instrument_in_use", "docs instrument_in_use");

// BillingApi: deletePaymentInstrument method
assertIncludes(billingApi, "deletePaymentInstrument(instrumentId: string", "billingApi deletePaymentInstrument");
assertIncludes(billingApi, '"DELETE",', "billingApi DELETE");
assertIncludes(billingApi, "payment-instruments/${encodeURIComponent(instrumentId)}", "billingApi instrument URL");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing delete-payment-instrument contract is aligned.");