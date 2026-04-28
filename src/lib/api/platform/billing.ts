import type { ApiClient } from "../client";
import type { BillingPlan, Tier } from "../types";

export class BillingApi {
  constructor(private client: ApiClient) {}

  plans() {
    return this.client.request<{
      supported_currencies: Array<"NGN" | "USD">;
      plans: BillingPlan[];
    }>("/billing/plans");
  }

  me() {
    return this.client.request<{
      tier: Tier;
      workspace_id: string;
      status: string;
      billing_currency: "NGN" | "USD";
      current_period_end: string;
      cancelled_at: string | null;
    }>("/billing/me");
  }

  checkout(body: {
    tier: "builder" | "team" | "mega_team";
    currency: "USD" | "NGN";
    redirect_url: string;
    workspace_id?: string;
  }) {
    return this.client.request<{
      payment_link: string;
      tx_ref: string;
      amount: number;
      amount_display: string;
      currency: "USD" | "NGN";
    }>("/billing/checkout", { method: "POST", body });
  }

  limits() {
    return this.client.request<{
      tier: Tier;
      limits: Record<string, number>;
      features: string[];
    }>("/billing/limits");
  }

  invoices() {
    return this.client.request<{
      invoices: Array<{
        id: string;
        amount_minor: number;
        amount_display: string;
        currency: "USD" | "NGN";
        status: string;
        tier: Tier;
        created_at: string;
      }>;
    }>("/billing/invoices");
  }

  contactSales() {
    return this.client.request<{
      tier: "enterprise";
      checkout_enabled: false;
      message: string;
      email: string;
    }>("/billing/contact-sales");
  }
}
