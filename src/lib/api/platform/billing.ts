import type { ApiClient } from "../client";
import type {
  ApiResult,
  BillingAiCreditGrantsResponse,
  BillingAiCreditUsageResponse,
  BillingAiCreditsBalance,
  BillingAiRefillCheckoutRequest,
  BillingCheckoutRequest,
  BillingCheckoutResponse,
  BillingInvoice,
  BillingInvoicePdfResponse,
  BillingPayment,
  BillingPaymentInstrument,
  BillingPaymentInstrumentRequest,
  BillingPlan,
  BillingPlanChangeRequest,
  BillingProduct,
  BillingProductType,
  BillingPurchaseIntent,
  BillingPurchaseIntentRequest,
  BillingResumeSubscriptionRequest,
  BillingCancelSubscriptionRequest,
  BillingSubscription,
  BillingWorkspaceSlotCheckoutRequest,
  BillingWorkspaceSlotLedgerEntry,
  BillingWorkspaceSlots,
  BillingAiUsageStatus,
} from "../types";

const BILLING_BASE = "/billing";

export interface BillingPaginationParams {
  limit?: number;
  offset?: number;
}

export interface BillingCursorPaginationParams {
  limit?: number;
  cursor?: string | null;
}

export interface BillingAiCreditUsageParams extends BillingCursorPaginationParams {
  status?: BillingAiUsageStatus | null;
}

export class BillingApi {
  constructor(private readonly client: ApiClient) {}

  createCheckout(body: BillingCheckoutRequest, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingCheckoutResponse>("/checkout", "POST", token, signal, body);
  }

  listProducts(signal?: AbortSignal): Promise<ApiResult<BillingProduct[]>> {
    return this.client.request<BillingProduct[]>(`${BILLING_BASE}/products`, { signal });
  }

  getProduct(productType: BillingProductType, productCode: string, signal?: AbortSignal) {
    return this.client.request<BillingProduct>(
      `${BILLING_BASE}/products/${encodeURIComponent(productType)}/${encodeURIComponent(productCode)}`,
      { signal }
    );
  }

  listPlans(signal?: AbortSignal): Promise<ApiResult<BillingPlan[]>> {
    return this.client.request<BillingPlan[]>(`${BILLING_BASE}/plans`, { signal });
  }

  createPurchaseIntent(
    body: BillingPurchaseIntentRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingPurchaseIntent>("/purchase-intents", "POST", token, signal, body);
  }

  getPurchaseIntent(intentId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingPurchaseIntent>(
      `/purchase-intents/${encodeURIComponent(intentId)}`,
      "GET",
      token,
      signal
    );
  }

  listWorkspacePurchaseIntents(
    workspaceId: string,
    params: Pick<BillingPaginationParams, "limit"> = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingPurchaseIntent[]>(
      `/workspace/${encodeURIComponent(workspaceId)}/purchase-intents${query(params)}`,
      "GET",
      token,
      signal
    );
  }

  createPaymentInstrument(
    body: BillingPaymentInstrumentRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingPaymentInstrument>(
      "/payment-instruments",
      "POST",
      token,
      signal,
      body,
      [201]
    );
  }

  listPaymentInstruments(
    params: BillingPaginationParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingPaymentInstrument[]>(
      `/payment-instruments${query(params)}`,
      "GET",
      token,
      signal
    );
  }

  getPaymentInstrument(instrumentId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingPaymentInstrument>(
      `/payment-instruments/${encodeURIComponent(instrumentId)}`,
      "GET",
      token,
      signal
    );
  }

  deletePaymentInstrument(instrumentId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<void>(
      `/payment-instruments/${encodeURIComponent(instrumentId)}`,
      "DELETE",
      token,
      signal,
      undefined,
      [204]
    );
  }

  listWorkspacePayments(
    workspaceId: string,
    params: BillingPaginationParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingPayment[]>(
      `/workspace/${encodeURIComponent(workspaceId)}/payments${query(params)}`,
      "GET",
      token,
      signal
    );
  }

  getWorkspacePayment(
    workspaceId: string,
    paymentId: string,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingPayment>(
      `/workspace/${encodeURIComponent(workspaceId)}/payments/${encodeURIComponent(paymentId)}`,
      "GET",
      token,
      signal
    );
  }

  listWorkspaceInvoices(
    workspaceId: string,
    params: BillingPaginationParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingInvoice[]>(
      `/workspace/${encodeURIComponent(workspaceId)}/invoices${query(params)}`,
      "GET",
      token,
      signal
    );
  }

  getWorkspaceInvoice(
    workspaceId: string,
    invoiceId: string,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingInvoice>(
      `/workspace/${encodeURIComponent(workspaceId)}/invoices/${encodeURIComponent(invoiceId)}`,
      "GET",
      token,
      signal
    );
  }

  getWorkspaceInvoicePdf(
    workspaceId: string,
    invoiceId: string,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingInvoicePdfResponse>(
      `/workspace/${encodeURIComponent(workspaceId)}/invoices/${encodeURIComponent(invoiceId)}/pdf`,
      "GET",
      token,
      signal
    );
  }

  getWorkspaceSubscription(workspaceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingSubscription>(
      `/workspace/${encodeURIComponent(workspaceId)}/subscription`,
      "GET",
      token,
      signal
    );
  }

  cancelWorkspaceSubscription(
    workspaceId: string,
    body: BillingCancelSubscriptionRequest = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingSubscription>(
      `/workspace/${encodeURIComponent(workspaceId)}/subscription/cancel`,
      "POST",
      token,
      signal,
      body
    );
  }

  resumeWorkspaceSubscription(
    workspaceId: string,
    body: BillingResumeSubscriptionRequest = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingSubscription>(
      `/workspace/${encodeURIComponent(workspaceId)}/subscription/resume`,
      "POST",
      token,
      signal,
      body
    );
  }

  downgradeWorkspaceSubscription(
    workspaceId: string,
    body: BillingPlanChangeRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingSubscription>(
      `/workspace/${encodeURIComponent(workspaceId)}/subscription/downgrade`,
      "POST",
      token,
      signal,
      body
    );
  }

  upgradeWorkspaceSubscription(
    workspaceId: string,
    body: BillingPlanChangeRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingSubscription>(
      `/workspace/${encodeURIComponent(workspaceId)}/subscription/upgrade`,
      "POST",
      token,
      signal,
      body
    );
  }

  getWorkspaceSlots(token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingWorkspaceSlots>("/workspace-slots", "GET", token, signal);
  }

  createWorkspaceSlotCheckout(
    body: BillingWorkspaceSlotCheckoutRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingCheckoutResponse>(
      "/workspace-slots/checkout",
      "POST",
      token,
      signal,
      body
    );
  }

  listWorkspaceSlotLedger(token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingWorkspaceSlotLedgerEntry[]>(
      "/workspace-slots/ledger",
      "GET",
      token,
      signal
    );
  }

  getAiCredits(workspaceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingAiCreditsBalance>(
      `/workspace/${encodeURIComponent(workspaceId)}/ai-credits`,
      "GET",
      token,
      signal
    );
  }

  createAiCreditsRefillCheckout(
    workspaceId: string,
    body: BillingAiRefillCheckoutRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingCheckoutResponse>(
      `/workspace/${encodeURIComponent(workspaceId)}/ai-credits/refills/checkout`,
      "POST",
      token,
      signal,
      body
    );
  }

  listAiCreditGrants(
    workspaceId: string,
    params: BillingCursorPaginationParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingAiCreditGrantsResponse>(
      `/workspace/${encodeURIComponent(workspaceId)}/ai-credits/grants${query(params)}`,
      "GET",
      token,
      signal
    );
  }

  listAiCreditUsage(
    workspaceId: string,
    params: BillingAiCreditUsageParams = {},
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingAiCreditUsageResponse>(
      `/workspace/${encodeURIComponent(workspaceId)}/ai-credits/usage${query(params)}`,
      "GET",
      token,
      signal
    );
  }

  private authed<T>(
    path: string,
    method: "GET" | "POST" | "DELETE",
    token?: string | null,
    signal?: AbortSignal,
    body?: unknown,
    expectedStatuses: readonly number[] = [200]
  ): Promise<ApiResult<T>> {
    return this.client.request<T>(`${BILLING_BASE}${path}`, {
      method,
      body,
      token,
      auth: token === undefined,
      signal,
      expectedStatuses,
    });
  }
}

function query(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params) as Array<
    [string, string | number | null | undefined]
  >) {
    if (value !== undefined && value !== null) search.set(key, String(value));
  }
  const value = search.toString();
  return value ? `?${value}` : "";
}
