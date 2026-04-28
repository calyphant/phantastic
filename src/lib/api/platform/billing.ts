import type { ApiClient } from "../client";
import type { ApiFailure, BillingPlan, Tier } from "../types";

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

  validateCheckoutInput(input: {
    tier: "builder" | "team" | "mega_team";
    currency: "USD" | "NGN";
    redirect_url: string;
    workspace_id?: string;
  }): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if ((input.tier === "team" || input.tier === "mega_team") && !input.workspace_id) {
      errors.push("workspace_id is required when tier is team or mega_team.");
    }
    try {
      new URL(input.redirect_url);
    } catch {
      errors.push("redirect_url must be a valid absolute URL.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "contact_sales_required"
    | "insufficient_workspace_role"
    | "validation_error"
    | "rate_limited"
    | "unauthenticated"
    | "unknown" {
    if (failure.meta.status === 401) return "unauthenticated";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 422 || failure.meta.status === 400) {
      const message = `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
      if (message.includes("enterprise") || message.includes("contact sales")) {
        return "contact_sales_required";
      }
      return "validation_error";
    }
    if (failure.meta.status === 403) {
      return "insufficient_workspace_role";
    }
    return "unknown";
  }
}
