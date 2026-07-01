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
assertIncludes(docs, "## GET /workspace/{workspace_id}/subscription", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "404", "docs 404 status");

// Types: BillingSubscription
assertIncludes(types, "export interface BillingSubscription", "types BillingSubscription");
assertIncludes(types, "id:", "types id");
assertIncludes(types, "workspace_id:", "types workspace_id");
assertIncludes(types, "status: BillingSubscriptionStatus", "types status");
assertIncludes(types, "billing_tier:", "types billing_tier");
assertIncludes(types, "current_period_start:", "types current_period_start");
assertIncludes(types, "current_period_end:", "types current_period_end");

// Types: BillingSubscriptionStatus
assertIncludes(types, "export type BillingSubscriptionStatus", "types BillingSubscriptionStatus");
assertIncludes(types, '"active"', "types active");
assertIncludes(types, '"past_due"', "types past_due");
assertIncludes(types, '"grace_period"', "types grace_period");
assertIncludes(types, '"cancelled"', "types cancelled");
assertIncludes(types, '"expired"', "types expired");
assertIncludes(types, '"explorer"', "types explorer");

// BillingApi: getWorkspaceSubscription method
assertIncludes(billingApi, "getWorkspaceSubscription(workspaceId: string", "billingApi getWorkspaceSubscription");
assertIncludes(billingApi, "BillingSubscription", "billingApi BillingSubscription");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/subscription", "billingApi subscription URL");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing get-workspace-subscription contract is aligned.");