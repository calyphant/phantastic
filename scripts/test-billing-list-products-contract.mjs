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
assertIncludes(docs, "## GET /products", "docs route heading");
assertIncludes(docs, "product_type", "docs product_type field");
assertIncludes(docs, "product_code", "docs product_code field");
assertIncludes(docs, "prices", "docs prices field");
assertIncludes(docs, "limits", "docs limits field");
assertIncludes(docs, "features", "docs features field");
assertIncludes(docs, "checkout_supported", "docs checkout_supported field");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "500", "docs 500 status");

// Types: BillingProduct
assertIncludes(types, "export interface BillingProduct", "types BillingProduct");
assertIncludes(types, "product_type: BillingProductType", "types product_type");
assertIncludes(types, "product_code:", "types product_code");
assertIncludes(types, "description:", "types description");
assertIncludes(types, "prices:", "types prices");
assertIncludes(types, "limits:", "types limits");
assertIncludes(types, "features:", "types features");
assertIncludes(types, "eligibility:", "types eligibility");
assertIncludes(types, "provider_support:", "types provider_support");
assertIncludes(types, "checkout_supported:", "types checkout_supported");

// Types: BillingProductType
assertIncludes(types, "export type BillingProductType", "types BillingProductType");
assertIncludes(types, '"subscription"', "types subscription");
assertIncludes(types, '"workspace_slot"', "types workspace_slot");
assertIncludes(types, '"ai_refill"', "types ai_refill");

// BillingApi: listProducts method
assertIncludes(billingApi, "listProducts(signal?: AbortSignal)", "billingApi listProducts");
assertIncludes(billingApi, "BillingProduct[]", "billingApi BillingProduct array");
assertIncludes(billingApi, "products`", "billingApi products URL");

console.log("Billing list-products contract is aligned.");