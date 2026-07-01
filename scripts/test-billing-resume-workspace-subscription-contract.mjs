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
assertIncludes(docs, "## POST /workspace/{workspace_id}/subscription/resume", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "400", "docs 400 status");
assertIncludes(docs, "404", "docs 404 status");
assertIncludes(docs, "409", "docs 409 status");

// Types: BillingResumeSubscriptionRequest
assertIncludes(types, "export interface BillingResumeSubscriptionRequest", "types BillingResumeSubscriptionRequest");

// BillingApi: resumeWorkspaceSubscription method
assertIncludes(billingApi, "resumeWorkspaceSubscription(", "billingApi resumeWorkspaceSubscription");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "BillingSubscription", "billingApi BillingSubscription");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/subscription/resume", "billingApi resume URL");
assertIncludes(billingApi, '"POST",', "billingApi POST");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing resume-workspace-subscription contract is aligned.");