import type { ApiClient } from "../client";
import type {
  ApiFailure,
  BillingCheckoutRequest,
  BillingCheckoutResponse,
  BillingContactSalesResponse,
  BillingFailureKind,
  BillingInvoicesResponse,
  BillingLimitsResponse,
  BillingMeResponse,
  BillingPlansResponse,
  BillingValidationResult,
} from "../types";

export type {
  BillingCheckoutRequest,
  BillingCheckoutResponse,
  BillingCheckoutTier,
  BillingContactSalesResponse,
  BillingCurrency,
  BillingFailureKind,
  BillingInvoice,
  BillingInvoicesResponse,
  BillingLimitsResponse,
  BillingMeResponse,
  BillingPlan,
  BillingPlansResponse,
  BillingValidationResult,
  PlanPrice,
} from "../types";

const CHECKOUT_TIERS: readonly BillingCheckoutRequest["tier"][] = ["builder", "team", "mega_team"];

const BILLING_CURRENCIES: readonly BillingCheckoutRequest["currency"][] = ["USD", "NGN"];

export class BillingApi {
  constructor(private client: ApiClient) {}

  plans() {
    return this.client.request<BillingPlansResponse>("/billing/plans");
  }

  me() {
    return this.client.request<BillingMeResponse>("/billing/me");
  }

  checkout(body: BillingCheckoutRequest) {
    return this.client.request<BillingCheckoutResponse>("/billing/checkout", {
      method: "POST",
      body,
    });
  }

  limits() {
    return this.client.request<BillingLimitsResponse>("/billing/limits");
  }

  invoices() {
    return this.client.request<BillingInvoicesResponse>("/billing/invoices");
  }

  contactSales() {
    return this.client.request<BillingContactSalesResponse>("/billing/contact-sales");
  }

  validateCheckoutInput(input: BillingCheckoutRequest): BillingValidationResult {
    const errors: string[] = [];
    if (!CHECKOUT_TIERS.includes(input.tier)) {
      errors.push("tier must be builder, team, or mega_team.");
    }
    if (!BILLING_CURRENCIES.includes(input.currency)) {
      errors.push("currency must be USD or NGN.");
    }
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

  classifyFailure(failure: ApiFailure): BillingFailureKind {
    if (failure.meta.status === 401) return "unauthenticated";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.error.code.toUpperCase() === "CONTACT_SALES_REQUIRED") {
      return "contact_sales_required";
    }
    if (failure.error.code.toUpperCase() === "INSUFFICIENT_WORKSPACE_ROLE") {
      return "insufficient_workspace_role";
    }
    if (failure.meta.status === 422 || failure.meta.status === 400) {
      const message =
        `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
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
