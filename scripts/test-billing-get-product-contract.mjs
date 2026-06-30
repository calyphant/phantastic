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
assertIncludes(docs, "## GET /products/{product_type}/{product_code}", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "404", "docs 404 status");
assertIncludes(docs, "unsupported_product_type", "docs unsupported_product_type");
assertIncludes(docs, "unsupported_product", "docs unsupported_product");

// Types: BillingGetProductFailureType
assertIncludes(types, "export type BillingGetProductFailureType", "types BillingGetProductFailureType");
assertIncludes(types, '"validation"', "types validation");
assertIncludes(types, '"unsupported_product_type"', "types unsupported_product_type");
assertIncludes(types, '"unsupported_product"', "types unsupported_product");
assertIncludes(types, '"not_found"', "types not_found");
assertIncludes(types, '"rate_limited"', "types rate_limited");
assertIncludes(types, '"unknown"', "types unknown");

// BillingApi: getProduct method
assertIncludes(billingApi, "getProduct(productType: BillingProductType", "billingApi getProduct");
assertIncludes(billingApi, "productCode: string", "billingApi productCode param");
assertIncludes(billingApi, "BillingProduct", "billingApi BillingProduct");
assertIncludes(billingApi, "products/${encodeURIComponent(productType)}/${encodeURIComponent(productCode)}", "billingApi product URL");
assertIncludes(billingApi, "signal?: AbortSignal", "billingApi signal param");

// BillingApi: classifyGetProductFailure
assertIncludes(billingApi, "classifyGetProductFailure(failure: ApiFailure)", "billingApi classifyGetProductFailure");
assertIncludes(billingApi, 'failure.meta.status === 422', "billingApi 422 handling");
assertIncludes(billingApi, 'failure.meta.status === 400', "billingApi 400 handling");
assertIncludes(billingApi, 'failure.meta.status === 404', "billingApi 404 handling");
assertIncludes(billingApi, 'failure.meta.status === 429', "billingApi 429 handling");
assertIncludes(billingApi, 'failure.meta.status === 503', "billingApi 503 handling");

console.log("Billing get-product contract is aligned.");