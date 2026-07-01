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
assertIncludes(docs, "## GET /workspace/{workspace_id}/ai-credits/grants", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");
assertIncludes(docs, "404", "docs 404 status");

// Types: BillingAiCreditGrant
assertIncludes(types, "export interface BillingAiCreditGrant", "types BillingAiCreditGrant");
assertIncludes(types, "id:", "types id");
assertIncludes(types, "amount:", "types amount");
assertIncludes(types, "status:", "types status");
assertIncludes(types, "quantity_granted:", "types quantity_granted");
assertIncludes(types, "expires_at:", "types expires_at");

// BillingApi: listAiCreditGrants method
assertIncludes(billingApi, "listAiCreditGrants(", "billingApi listAiCreditGrants");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "BillingAiCreditGrantsResponse", "billingApi BillingAiCreditGrantsResponse");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/ai-credits/grants", "billingApi grants URL");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing list-ai-credit-grants contract is aligned.");