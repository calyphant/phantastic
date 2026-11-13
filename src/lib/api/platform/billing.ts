import type { ApiClient } from "../client";
import {
  plansApiV1BillingPlansGet,
  productApiV1BillingProductsProductTypeProductCodeGet,
  productsApiV1BillingProductsGet,
} from "../generated";
import { toApiResult } from "../transport";
import type {
  ApiResult,
  BillingAiCreditGrantsResponse,
  BillingAiCreditUsageResponse,
  BillingAiCreditsBalance,
  BillingAiRefillCheckoutRequest,
  BillingCheckoutRequest,
  BillingCheckoutResponse,
  BillingCheckoutAuthorizeRequest,
  BillingAccount,
  BillingAccountPatchRequest,
  BillingErrorCode,
  BillingFailureType,
  BillingGetProductFailureType,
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
  BillingSubscriptionChangeFailureType,
  BillingWorkspaceSlotCheckoutRequest,
  BillingWorkspaceSlotLedgerEntry,
  BillingWorkspaceSlots,
  BillingAiUsageStatus,
  ApiFailure,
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

/**
 * The contract types plan limits as `{ [key]: unknown }`. The limits page draws numbers only, so
 * the narrowing lives here once instead of in every page that reads a plan.
 */
export function numericPlanLimits(
  limits: Record<string, unknown> | undefined
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(limits ?? {})) {
    if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
  }
  return out;
}

export class BillingApi {
  constructor(private readonly client: ApiClient) {}

  createCheckout(body: BillingCheckoutRequest, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingCheckoutResponse>("/checkout", "POST", token, signal, body);
  }

  authorizeCheckout(
    checkoutIntentId: string,
    body: BillingCheckoutAuthorizeRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingCheckoutResponse>(
      `/checkout/${encodeURIComponent(checkoutIntentId)}/authorize`,
      "POST",
      token,
      signal,
      body
    );
  }

  listProducts(signal?: AbortSignal) {
    return toApiResult(productsApiV1BillingProductsGet({ client: this.client.generated, signal }));
  }

  getProduct(productType: BillingProductType, productCode: string, signal?: AbortSignal) {
    return toApiResult(
      productApiV1BillingProductsProductTypeProductCodeGet({
        client: this.client.generated,
        path: { product_type: productType, product_code: productCode },
        signal,
      })
    );
  }

  listPlans(signal?: AbortSignal) {
    return toApiResult(plansApiV1BillingPlansGet({ client: this.client.generated, signal }));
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

  listInvoices(params: BillingPaginationParams = {}, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingInvoice[]>(`/invoices${query(params)}`, "GET", token, signal);
  }

  getInvoice(invoiceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingInvoice>(
      `/invoices/${encodeURIComponent(invoiceId)}`,
      "GET",
      token,
      signal
    );
  }

  getInvoicePdf(invoiceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingInvoicePdfResponse>(
      `/invoices/${encodeURIComponent(invoiceId)}/pdf`,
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

  getWorkspaceBillingAccount(workspaceId: string, token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingAccount>(
      `/workspace/${encodeURIComponent(workspaceId)}/billing-account`,
      "GET",
      token,
      signal
    );
  }

  updateWorkspaceBillingAccount(
    workspaceId: string,
    body: BillingAccountPatchRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingAccount>(
      `/workspace/${encodeURIComponent(workspaceId)}/billing-account`,
      "PATCH",
      token,
      signal,
      body
    );
  }

  getPersonalBillingAccount(token?: string | null, signal?: AbortSignal) {
    return this.authed<BillingAccount>("/billing-account", "GET", token, signal);
  }

  updatePersonalBillingAccount(
    body: BillingAccountPatchRequest,
    token?: string | null,
    signal?: AbortSignal
  ) {
    return this.authed<BillingAccount>("/billing-account", "PATCH", token, signal, body);
  }

  classifyBillingFailure(failure: ApiFailure): BillingFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 400) {
      const code = failure.error.code as BillingErrorCode | undefined;
      if (code === "idempotency_key_required") return "idempotency_key_required";
      if (code === "idempotency_key_too_long") return "idempotency_key_too_long";
      if (code === "invalid_idempotency_key") return "invalid_idempotency_key";
      if (code === "redirect_url_required") return "redirect_url_required";
      if (code === "invalid_redirect_url") return "invalid_redirect_url";
      if (code === "unsupported_product_type") return "unsupported_product_type";
      if (code === "checkout_plan_unsupported") return "checkout_plan_unsupported";
      if (code === "checkout_product_type_unsupported") return "checkout_product_type_unsupported";
      if (code === "product_unavailable") return "product_unavailable";
      if (code === "sales_contact_required") return "sales_contact_required";
      if (code === "workspace_required") return "workspace_required";
      if (code === "workspace_id_required") return "workspace_id_required";
      if (code === "billing_profile_incomplete") return "billing_profile_incomplete";
      return "validation";
    }
    if (failure.meta.status === 403) return "payment_instrument_access_denied";
    if (failure.meta.status === 404) {
      const code = failure.error.code as BillingErrorCode | undefined;
      if (code === "unsupported_product") return "unsupported_product";
      if (code === "purchase_intent_not_found") return "purchase_intent_not_found";
      if (code === "payment_instrument_not_found") return "payment_instrument_not_found";
      if (code === "payment_not_found") return "payment_not_found";
      if (code === "invoice_not_found") return "invoice_not_found";
      if (code === "billing_account_not_found") return "billing_account_not_found";
      if (code === "checkout_intent_not_found") return "checkout_intent_not_found";
      return "not_found";
    }
    if (failure.meta.status === 409) {
      const code = failure.error.code as BillingErrorCode | undefined;
      if (code === "idempotency_conflict") return "idempotency_conflict";
      if (code === "intent_not_reusable") return "intent_not_reusable";
      if (code === "checkout_intent_not_reusable") return "checkout_intent_not_reusable";
      if (code === "checkout_intent_consumed") return "checkout_intent_consumed";
      if (code === "checkout_in_progress") return "checkout_in_progress";
      if (code === "checkout_authorization_mismatch") return "checkout_authorization_mismatch";
      if (code === "card_fingerprint_owner_conflict") return "card_fingerprint_owner_conflict";
      if (code === "card_fingerprint_payload_conflict") return "card_fingerprint_payload_conflict";
      if (code === "instrument_has_payment_history") return "instrument_has_payment_history";
      if (code === "instrument_in_use") return "instrument_in_use";
      return "unknown";
    }
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 502) return "payment_provider_rejected";
    if (failure.meta.status === 503) {
      const code = failure.error.code as BillingErrorCode | undefined;
      if (code === "product_price_unavailable") return "product_price_unavailable";
      if (code === "payment_provider_unavailable") return "payment_provider_unavailable";
      return "unknown";
    }
    if (failure.meta.status === 504) return "payment_provider_timeout";
    if (failure.meta.status === 500) {
      const code = failure.error.code as BillingErrorCode | undefined;
      if (code === "invoice_pdf_generation_failed") return "invoice_pdf_generation_failed";
      return "unknown";
    }
    return "unknown";
  }

  classifyGetProductFailure(failure: ApiFailure): BillingGetProductFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 404) {
      const code = failure.error.code as BillingErrorCode | undefined;
      if (code === "PRODUCT_NOT_FOUND") return "PRODUCT_NOT_FOUND";
      return "not_found";
    }
    if (failure.meta.status === 429) return "rate_limited";
    return "unknown";
  }

  classifySubscriptionChangeFailure(failure: ApiFailure): BillingSubscriptionChangeFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 400) {
      const code = failure.error.code as BillingErrorCode | undefined;
      if (code === "target_plan_code_required") return "target_plan_code_required";
      if (code === "downgrade_plan_unsupported") return "downgrade_plan_unsupported";
      if (code === "not_a_downgrade") return "not_a_downgrade";
      if (code === "upgrade_plan_unsupported") return "upgrade_plan_unsupported";
      return "validation";
    }
    if (failure.meta.status === 404) {
      const code = failure.error.code as BillingErrorCode | undefined;
      if (code === "subscription_not_found") return "subscription_not_found";
      return "not_found";
    }
    if (failure.meta.status === 409) {
      const code = failure.error.code as BillingErrorCode | undefined;
      if (code === "cancelled_subscription") return "cancelled_subscription";
      if (code === "downgrade_in_progress") return "downgrade_in_progress";
      if (code === "upgrade_in_progress") return "upgrade_in_progress";
      return "unknown";
    }
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "unknown";
    return "unknown";
  }

  private authed<T>(
    path: string,
    method: "GET" | "POST" | "PATCH" | "DELETE",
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
