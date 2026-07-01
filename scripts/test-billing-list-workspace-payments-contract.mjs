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
assertIncludes(docs, "## GET /workspace/{workspace_id}/payments", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");
assertIncludes(docs, "404", "docs 404 status");

// Types: BillingPayment
assertIncludes(types, "export interface BillingPayment", "types BillingPayment");
assertIncludes(types, "id:", "types id");
assertIncludes(types, "workspace_id:", "types workspace_id");
assertIncludes(types, "status: BillingPaymentStatus", "types status");
assertIncludes(types, "amount_minor:", "types amount_minor");
assertIncludes(types, "currency:", "types currency");

// Types: BillingPaymentStatus
assertIncludes(types, "export type BillingPaymentStatus", "types BillingPaymentStatus");
assertIncludes(types, '"pending"', "types pending");
assertIncludes(types, '"successful"', "types successful");
assertIncludes(types, '"failed"', "types failed");
assertIncludes(types, '"refunded"', "types refunded");

// BillingApi: listWorkspacePayments method
assertIncludes(billingApi, "listWorkspacePayments(", "billingApi listWorkspacePayments");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "BillingPayment[]", "billingApi BillingPayment array");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/payments", "billingApi payments URL");

console.log("Billing list-workspace-payments contract is aligned.");