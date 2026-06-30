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
assertIncludes(docs, "## POST /workspace/{workspace_id}/subscription/cancel", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "404", "docs 404 status");
assertIncludes(docs, "409", "docs 409 status");
assertIncludes(docs, "subscription_not_found", "docs subscription_not_found");
assertIncludes(docs, "cancelled_subscription", "docs cancelled_subscription");

// Types: BillingCancelSubscriptionRequest
assertIncludes(types, "export interface BillingCancelSubscriptionRequest", "types BillingCancelSubscriptionRequest");

// BillingApi: cancelWorkspaceSubscription method
assertIncludes(billingApi, "cancelWorkspaceSubscription(", "billingApi cancelWorkspaceSubscription");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "BillingSubscription", "billingApi BillingSubscription");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/subscription/cancel", "billingApi cancel URL");
assertIncludes(billingApi, '"POST",', "billingApi POST");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

// BillingApi: classifySubscriptionChangeFailure
assertIncludes(billingApi, "classifySubscriptionChangeFailure(failure: ApiFailure)", "billingApi classifySubscriptionChangeFailure");
assertIncludes(billingApi, 'failure.meta.status === 422', "billingApi 422 handling");
assertIncludes(billingApi, 'failure.meta.status === 404', "billingApi 404 handling");
assertIncludes(billingApi, 'failure.meta.status === 409', "billingApi 409 handling");
assertIncludes(billingApi, 'failure.meta.status === 429', "billingApi 429 handling");

console.log("Billing cancel-workspace-subscription contract is aligned.");