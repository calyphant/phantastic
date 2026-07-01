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
assertIncludes(docs, "## GET /workspace-slots/ledger", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");

// Types: BillingWorkspaceSlotLedgerEntry
assertIncludes(types, "export interface BillingWorkspaceSlotLedgerEntry", "types BillingWorkspaceSlotLedgerEntry");
assertIncludes(types, "id:", "types id");
assertIncludes(types, "quantity:", "types quantity");
assertIncludes(types, "action:", "types action");
assertIncludes(types, "created_at:", "types created_at");

// BillingApi: listWorkspaceSlotLedger method
assertIncludes(billingApi, "listWorkspaceSlotLedger(token?: string | null", "billingApi listWorkspaceSlotLedger");
assertIncludes(billingApi, "BillingWorkspaceSlotLedgerEntry[]", "billingApi BillingWorkspaceSlotLedgerEntry array");
assertIncludes(billingApi, "workspace-slots/ledger", "billingApi ledger URL");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing list-workspace-slot-ledger contract is aligned.");