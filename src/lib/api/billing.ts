/**
 * src/lib/api/billing.ts
 *
 * Billing plans, subscriptions, Flutterwave checkout, and invoices.
 *
 * ── Currency ──────────────────────────────────────────────────────────────────
 * Plans are priced in both NGN and USD.
 * Use getBillingLimits() to check what the user's current tier allows.
 *
 * ── Checkout ──────────────────────────────────────────────────────────────────
 * initiateCheckout() returns a Flutterwave payment_link — redirect the user to it.
 * After payment, Flutterwave calls the webhook. The tier upgrade happens server-side.
 * Team plans (team, mega_team) require workspace_id + owner/admin role.
 *
 * ── Webhook ───────────────────────────────────────────────────────────────────
 * /billing/webhook is Flutterwave's receiver — NOT for frontend calls.
 * On successful payment, the backend fires `billing_plan_upgraded` WS + email notification.
 *
 * ── Enterprise ────────────────────────────────────────────────────────────────
 * contactSales() returns enterprise plan info and contact details.
 * Use this to render the enterprise plan card or "Talk to Sales" CTA.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  BillingPlansResponse,
  BillingSubscription,
  BillingLimits,
  CheckoutParams,
  CheckoutResponse,
  InvoicesResponse,
  ContactSalesResponse,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function listPlans(opts: Pick<RequestOptions, "fetchImpl"> = {}): Promise<ApiResult<BillingPlansResponse>> {
  return apiCall("/billing/plans", opts);
}

export function getCurrentSubscription(opts: AuthOpts): Promise<ApiResult<BillingSubscription>> {
  return apiCall("/billing/me", opts);
}

export function getBillingLimits(opts: AuthOpts): Promise<ApiResult<BillingLimits>> {
  return apiCall("/billing/limits", opts);
}

/** Returns a Flutterwave payment_link. Redirect the user to it. */
export function initiateCheckout(
  params: CheckoutParams,
  opts: AuthOpts
): Promise<ApiResult<CheckoutResponse>> {
  return apiCall("/billing/checkout", { method: "POST", body: params, ...opts });
}

export function getInvoices(opts: AuthOpts): Promise<ApiResult<InvoicesResponse>> {
  return apiCall("/billing/invoices", opts);
}

/**
 * Enterprise plan info and contact details.
 * No auth required — renders on the public pricing page and the
 * enterprise tier card in the billing settings.
 *
 * Use the returned contact_email / calendly_url to render the
 * "Talk to Sales" CTA button.
 */
export function contactSales(
  opts: Pick<RequestOptions, "fetchImpl"> = {}
): Promise<ApiResult<ContactSalesResponse>> {
  return apiCall("/billing/contact-sales", opts);
}