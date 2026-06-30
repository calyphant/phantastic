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
assertIncludes(docs, "## GET /workspace/{workspace_id}/invoices/{invoice_id}/pdf", "docs route heading");
assertIncludes(docs, "200", "docs 200 status");
assertIncludes(docs, "403", "docs 403 status");
assertIncludes(docs, "404", "docs 404 status");
assertIncludes(docs, "PDF download URL", "docs PDF return description");

// Types: BillingInvoicePdfResponse
assertIncludes(types, "export interface BillingInvoicePdfResponse", "types BillingInvoicePdfResponse");
assertIncludes(types, "pdf_url:", "types pdf_url field");

// BillingApi: getWorkspaceInvoicePdf method
assertIncludes(billingApi, "getWorkspaceInvoicePdf(", "billingApi getWorkspaceInvoicePdf");
assertIncludes(billingApi, "workspaceId: string", "billingApi workspaceId param");
assertIncludes(billingApi, "invoiceId: string", "billingApi invoiceId param");
assertIncludes(billingApi, "BillingInvoicePdfResponse", "billingApi BillingInvoicePdfResponse");
assertIncludes(billingApi, "workspace/${encodeURIComponent(workspaceId)}/invoices/${encodeURIComponent(invoiceId)}/pdf", "billingApi pdf URL");

console.log("Billing get-workspace-invoice-pdf contract is aligned.");