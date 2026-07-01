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
assertIncludes(docs, "## GET /workspace/{workspace_id}/invoices", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");
assertIncludes(docs, "404", "docs 404 status");

// Types: BillingInvoice
assertIncludes(types, "export interface BillingInvoice", "types BillingInvoice");
assertIncludes(types, "id:", "types id");
assertIncludes(types, "workspace_id:", "types workspace_id");
assertIncludes(types, "status: BillingInvoiceStatus", "types status");
assertIncludes(types, "amount_minor:", "types amount_minor");
assertIncludes(types, "currency:", "types currency");
assertIncludes(types, "due_at:", "types due_at");
assertIncludes(types, "invoice_number:", "types invoice_number");

// Types: BillingInvoiceStatus
assertIncludes(types, "export type BillingInvoiceStatus", "types BillingInvoiceStatus");
assertIncludes(types, '"draft"', "types draft");
assertIncludes(types, '"open"', "types open");
assertIncludes(types, '"paid"', "types paid");
assertIncludes(types, '"void"', "types void");
assertIncludes(types, '"uncollectible"', "types uncollectible");

// BillingApi: listWorkspaceInvoices method
assertIncludes(billingApi, "listWorkspaceInvoices(", "billingApi listWorkspaceInvoices");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "BillingInvoice[]", "billingApi BillingInvoice array");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/invoices", "billingApi invoices URL");

console.log("Billing list-workspace-invoices contract is aligned.");