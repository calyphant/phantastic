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
assertIncludes(docs, "## GET /plans", "docs route heading");
assertIncludes(docs, "tier", "docs tier field");
assertIncludes(docs, "plan_code", "docs plan_code field");
assertIncludes(docs, "prices", "docs prices field");
assertIncludes(docs, "limits", "docs limits field");
assertIncludes(docs, "features", "docs features field");
assertIncludes(docs, "200", "docs 200 status");

// Types: BillingPlan
assertIncludes(types, "export interface BillingPlan", "types BillingPlan");
assertIncludes(types, "tier:", "types tier");
assertIncludes(types, "plan_code:", "types plan_code");
assertIncludes(types, "prices:", "types prices");
assertIncludes(types, "limits:", "types limits");
assertIncludes(types, "features:", "types features");
assertIncludes(types, "checkout_supported:", "types checkout_supported");

// BillingApi: listPlans method
assertIncludes(billingApi, "listPlans(signal?: AbortSignal)", "billingApi listPlans");
assertIncludes(billingApi, "BillingPlan[]", "billingApi BillingPlan array");
assertIncludes(billingApi, "plans`", "billingApi plans URL");

console.log("Billing list-plans contract is aligned.");