// src/lib/api/billing.ts
/**
 * Calyphant API — Billing
 *
 * Covers:
 *  - GET /api/v1/billing/plans
 *  - GET /api/v1/billing/me
 *  - POST /api/v1/billing/checkout
 *  - GET /api/v1/billing/invoices
 *  - GET /api/v1/billing/limits
 */

import { get, post } from './client.ts';

export type BillingCurrency = 'NGN' | 'USD';
export type BillingTier = 'free' | 'pro' | 'team' | 'enterprise';
export type SubscriptionStatus = 'active' | 'cancelled' | 'past_due' | 'trialing';

// ─── Plans ────────────────────────────────────────────────────────────────────

export interface CurrencyPrice {
	amount_minor: number; // kobo for NGN, cents for USD
	display: string; // pre-formatted e.g. "₦15,000" or "$10.00"
	currency: BillingCurrency;
}

export interface PlanLimits {
	connections: number;
	backups: number;
	backup_retention_days: number;
	workspace_members: number;
	saved_queries: number;
	ai_requests_per_day: number;
	streaming_rows: number;
	query_timeout_seconds: number;
}

export interface Plan {
	tier: BillingTier;
	prices: Record<BillingCurrency, CurrencyPrice>;
	limits: PlanLimits;
	features: string[];
}

export interface PlansResponse {
	supported_currencies: BillingCurrency[];
	plans: Plan[];
}

/** List all plans with prices in NGN and USD. No auth required. */
export function listPlans(): Promise<PlansResponse> {
	return get<PlansResponse>('/api/v1/billing/plans');
}

// ─── Subscription status ──────────────────────────────────────────────────────

export interface SubscriptionStatus_ {
	tier: BillingTier;
	status: SubscriptionStatus;
	billing_currency: BillingCurrency | null;
	current_period_end: string | null;
	cancelled_at: string | null;
}

/** Get the current user's subscription status. */
export function getSubscription(): Promise<SubscriptionStatus_> {
	return get<SubscriptionStatus_>('/api/v1/billing/me');
}

// ─── Checkout ─────────────────────────────────────────────────────────────────

export interface CheckoutInput {
	tier: Exclude<BillingTier, 'free'>;
	currency: BillingCurrency;
	redirect_url: string;
}

export interface CheckoutResponse {
	payment_link: string;
	tx_ref: string;
	amount: number;
	amount_display: string;
	currency: BillingCurrency;
}

/**
 * Initiate a Flutterwave payment.
 * Redirect the user to `payment_link` to complete payment.
 * Enterprise tier has no listed price — throws CalyphantError (400).
 */
export function initiateCheckout(input: CheckoutInput): Promise<CheckoutResponse> {
	return post<CheckoutResponse>('/api/v1/billing/checkout', input);
}

// ─── Invoices ─────────────────────────────────────────────────────────────────

export type InvoiceStatus = 'successful' | 'pending' | 'failed';

export interface Invoice {
	id: string;
	amount_minor: number;
	amount_display: string;
	currency: BillingCurrency;
	status: InvoiceStatus;
	tier: BillingTier;
	created_at: string;
}

export interface InvoicesResponse {
	invoices: Invoice[];
}

/** Payment history with currency per invoice. */
export function listInvoices(): Promise<InvoicesResponse> {
	return get<InvoicesResponse>('/api/v1/billing/invoices');
}

// ─── Limits ───────────────────────────────────────────────────────────────────

export interface BillingLimitsResponse {
	tier: BillingTier;
	limits: PlanLimits; // -1 means unlimited (enterprise)
	features: string[];
}

/** Current user's usage limits based on their tier. */
export function getBillingLimits(): Promise<BillingLimitsResponse> {
	return get<BillingLimitsResponse>('/api/v1/billing/limits');
}
