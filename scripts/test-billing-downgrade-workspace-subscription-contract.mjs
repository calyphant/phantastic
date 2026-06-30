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
assertIncludes(docs, "## POST /workspace/{workspace_id}/subscription/downgrade", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "404", "docs 404 status");
assertIncludes(docs, "409", "docs 409 status");
assertIncludes(docs, "downgrade_plan_unsupported", "docs downgrade_plan_unsupported");
assertIncludes(docs, "downgrade_in_progress", "docs downgrade_in_progress");
assertIncludes(docs, "not_a_downgrade", "docs not_a_downgrade");

// Types: BillingPlanChangeRequest
assertIncludes(types, "export interface BillingPlanChangeRequest", "types BillingPlanChangeRequest");
assertIncludes(types, "target_plan_code:", "types target_plan_code");

// Types: BillingSubscriptionChangeFailureType
assertIncludes(types, "export type BillingSubscriptionChangeFailureType", "types BillingSubscriptionChangeFailureType");
assertIncludes(types, '"downgrade_plan_unsupported"', "types downgrade_plan_unsupported");
assertIncludes(types, '"not_a_downgrade"', "types not_a_downgrade");
assertIncludes(types, '"downgrade_in_progress"', "types downgrade_in_progress");

// BillingApi: downgradeWorkspaceSubscription method
assertIncludes(billingApi, "downgradeWorkspaceSubscription(", "billingApi downgradeWorkspaceSubscription");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "BillingPlanChangeRequest", "billingApi BillingPlanChangeRequest");
assertIncludes(billingApi, "BillingSubscription", "billingApi BillingSubscription");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/subscription/downgrade", "billingApi downgrade URL");
assertIncludes(billingApi, '"POST",', "billingApi POST");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing downgrade-workspace-subscription contract is aligned.");