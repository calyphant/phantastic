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
assertIncludes(docs, "## GET /workspace/{workspace_id}/ai-credits", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");
assertIncludes(docs, "404", "docs 404 status");

// Types: BillingAiCreditsBalance
assertIncludes(types, "export interface BillingAiCreditsBalance", "types BillingAiCreditsBalance");
assertIncludes(types, "total_remaining:", "types total_remaining");
assertIncludes(types, "monthly_remaining:", "types monthly_remaining");

// BillingApi: getAiCredits method
assertIncludes(billingApi, "getAiCredits(workspaceId: string", "billingApi getAiCredits");
assertIncludes(billingApi, "BillingAiCreditsBalance", "billingApi BillingAiCreditsBalance");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/ai-credits", "billingApi ai-credits URL");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing get-ai-credits contract is aligned.");