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
assertIncludes(docs, "## GET /workspace/{workspace_id}/purchase-intents", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "404", "docs 404 status");

// BillingApi: listWorkspacePurchaseIntents method
assertIncludes(billingApi, "listWorkspacePurchaseIntents(", "billingApi listWorkspacePurchaseIntents");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "BillingPurchaseIntent[]", "billingApi BillingPurchaseIntent array");
assertIncludes(billingApi, "${encodeURIComponent(workspaceId)}/purchase-intents", "billingApi workspace purchase-intents URL");

console.log("Billing list-workspace-purchase-intents contract is aligned.");