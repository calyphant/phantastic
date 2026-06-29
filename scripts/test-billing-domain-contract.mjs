import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const billingDoc = readFileSync("src/docs/api/billing.md", "utf8");
const billingApi = readFileSync("src/lib/api/platform/billing.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const errors = readFileSync("src/lib/api/errors.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeContracts = [
  ["POST /checkout", "createCheckout"],
  ["GET /products", "listProducts"],
  ["GET /products/{product_type}/{product_code}", "getProduct"],
  ["GET /plans", "listPlans"],
  ["POST /purchase-intents", "createPurchaseIntent"],
  ["GET /purchase-intents/{intent_id}", "getPurchaseIntent"],
  ["GET /workspace/{workspace_id}/purchase-intents", "listWorkspacePurchaseIntents"],
  ["POST /payment-instruments", "createPaymentInstrument"],
  ["GET /payment-instruments", "listPaymentInstruments"],
  ["GET /payment-instruments/{instrument_id}", "getPaymentInstrument"],
  ["DELETE /payment-instruments/{instrument_id}", "deletePaymentInstrument"],
  ["GET /workspace/{workspace_id}/payments", "listWorkspacePayments"],
  ["GET /workspace/{workspace_id}/payments/{payment_id}", "getWorkspacePayment"],
  ["GET /workspace/{workspace_id}/invoices", "listWorkspaceInvoices"],
  ["GET /workspace/{workspace_id}/invoices/{invoice_id}", "getWorkspaceInvoice"],
  ["GET /workspace/{workspace_id}/invoices/{invoice_id}/pdf", "getWorkspaceInvoicePdf"],
  ["GET /workspace/{workspace_id}/subscription", "getWorkspaceSubscription"],
  ["POST /workspace/{workspace_id}/subscription/cancel", "cancelWorkspaceSubscription"],
  ["POST /workspace/{workspace_id}/subscription/resume", "resumeWorkspaceSubscription"],
  ["POST /workspace/{workspace_id}/subscription/downgrade", "downgradeWorkspaceSubscription"],
  ["POST /workspace/{workspace_id}/subscription/upgrade", "upgradeWorkspaceSubscription"],
  ["GET /workspace-slots", "getWorkspaceSlots"],
  ["POST /workspace-slots/checkout", "createWorkspaceSlotCheckout"],
  ["GET /workspace-slots/ledger", "listWorkspaceSlotLedger"],
  ["GET /workspace/{workspace_id}/ai-credits", "getAiCredits"],
  ["POST /workspace/{workspace_id}/ai-credits/refills/checkout", "createAiCreditsRefillCheckout"],
  ["GET /workspace/{workspace_id}/ai-credits/grants", "listAiCreditGrants"],
  ["GET /workspace/{workspace_id}/ai-credits/usage", "listAiCreditUsage"],
];

const documentedFrontendRoutes = [...billingDoc.matchAll(/^##\s+([A-Z]+\s+[^\n]+)/gm)]
  .map(([, route]) => route)
  .filter((route) => route !== "POST /webhooks/flutterwave");
assert.deepEqual(
  documentedFrontendRoutes,
  routeContracts.map(([route]) => route)
);

for (const [route, method] of routeContracts) {
  assert.match(billingDoc, new RegExp(`^## ${escapeRegExp(route)}$`, "m"));
  assert.match(billingApi, new RegExp(`\\n  ${method}\\(`));
}

for (const requiredType of [
  "BillingCheckoutRequest",
  "BillingCheckoutResponse",
  "BillingProduct",
  "BillingPlan",
  "BillingPurchaseIntent",
  "BillingPaymentInstrument",
  "BillingPayment",
  "BillingInvoice",
  "BillingSubscription",
  "BillingWorkspaceSlots",
  "BillingAiCreditsBalance",
  "BillingAiCreditGrantsResponse",
  "BillingAiCreditUsageResponse",
  "BillingErrorCode",
]) {
  assert.match(types, new RegExp(`(interface|type) ${requiredType}\\b`));
}

assert.match(index, /platform:\s*{\s*billing: BillingApi;/s);
assert.match(index, /billing: new BillingApi\(client\)/);
assert.match(errors, /isStructuredErrorDetail/);
assert.ok(packageJson.scripts["test:billing-domain"]);
assert.ok(packageJson.scripts.test.includes("npm run test:billing-domain"));

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
