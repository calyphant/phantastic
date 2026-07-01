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
assertIncludes(docs, "## GET /workspace-slots", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");

// Types: BillingWorkspaceSlots
assertIncludes(types, "export interface BillingWorkspaceSlots", "types BillingWorkspaceSlots");
assertIncludes(types, "total:", "types total");
assertIncludes(types, "used:", "types used");
assertIncludes(types, "available:", "types available");

// BillingApi: getWorkspaceSlots method
assertIncludes(billingApi, "getWorkspaceSlots(token?: string | null", "billingApi getWorkspaceSlots");
assertIncludes(billingApi, "BillingWorkspaceSlots", "billingApi BillingWorkspaceSlots");
assertIncludes(billingApi, "workspace-slots", "billingApi workspace-slots URL");
assertIncludes(billingApi, "token?: string | null", "billingApi token param");

console.log("Billing get-workspace-slots contract is aligned.");