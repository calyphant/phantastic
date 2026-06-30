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
assertIncludes(docs, "## GET /workspace/{workspace_id}/ai-credits/usage", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");
assertIncludes(docs, "404", "docs 404 status");

// Types: BillingAiCreditUsageEntry
assertIncludes(types, "export interface BillingAiCreditUsageEntry", "types BillingAiCreditUsageEntry");
assertIncludes(types, "quantity:", "types quantity");
assertIncludes(types, "occurred_at:", "types occurred_at");

// BillingApi: listAiCreditUsage method
assertIncludes(billingApi, "listAiCreditUsage(", "billingApi listAiCreditUsage");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "BillingAiCreditUsageResponse", "billingApi BillingAiCreditUsageResponse");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/ai-credits/usage", "billingApi usage URL");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing list-ai-credit-usage contract is aligned.");