/**
 * src/lib/api/platform/billing.ts
 *
 * Billing domain API client.
 *
 * BASE URL  : /api/v1
 * PREFIX    : /billing
 * AUTH      : Bearer JWT — all endpoints EXCEPT /billing/plans and /billing/contact-sales
 *
 * MENTAL MODEL:
 *   - Subscriptions are workspace-scoped. Workspace tier takes precedence over user tier.
 *   - /billing/me returns the effective tier for the currently active workspace.
 *   - Payment is processed by Flutterwave. Calyphant never stores raw card data.
 *   - After successful payment, tier update propagates via webhook (async).
 *     Poll /billing/me after redirect — do NOT assume tier changed immediately.
 *   - The JWT `tier` claim may lag behind a recent upgrade until token refresh.
 *     Always use /billing/limits for feature gating decisions.
 *
 * CURRENCY RULES:
 *   - All prices in API responses are in MINOR UNITS (kobo / cents).
 *   - Use the pre-formatted `display` string for all UI text.
 *   - NGN: display WITHOUT decimal places (₦17,000)
 *   - USD: display WITH two decimal places ($12.00)
 *   - Currency is locked after the first successful payment.
 *
 * TIER ORDER (ascending):
 *   explorer → builder → team → mega_team → enterprise
 *
 * LEGACY ALIASES (may appear in older JWTs — handle gracefully):
 *   "free" → "explorer"
 *   "pro"  → "builder"
 */

// ─── Shared types ─────────────────────────────────────────────────────────────

export interface ApiError {
  error: string;
  code:
    | "HTTP_ERROR"
    | "VALIDATION_ERROR"
    | "FORBIDDEN"
    | "UNAUTHENTICATED"
    | "RATE_LIMITED"
    | "INTERNAL_ERROR";
  detail:
    | Array<{ field: string; message: string; type: string }>
    | null;
  request_id: string;
}

export type Tier =
  | "explorer"
  | "builder"
  | "team"
  | "mega_team"
  | "enterprise"
  // Legacy aliases — normalize to canonical names in UI display
  | "free"
  | "pro";

export type Currency = "NGN" | "USD";

export type SubscriptionStatus = "active" | "cancelled";

// ─── Tier display names ───────────────────────────────────────────────────────

/** Map canonical + legacy tier values to display names. Used in <PlanBadge>. */
export const TIER_DISPLAY_NAMES: Record<string, string> = {
  explorer: "Explorer",
  builder: "Builder",
  team: "Team",
  mega_team: "Mega Team",
  enterprise: "Enterprise",
  // Legacy aliases
  free: "Explorer",
  pro: "Builder",
};

// ─── Feature flags ────────────────────────────────────────────────────────────

/**
 * Feature flag identifiers from billing tiers.
 * Use these to conditionally show/hide entire UI sections (not just disable buttons).
 * Always derive from /billing/limits `features` array — NEVER hardcode.
 */
export type FeatureFlag =
  | "basic_editor"
  | "schema_viewer"
  | "query_editor"
  | "ai_assist_lite"
  | "ai_assist"
  | "backups"
  | "migrations"
  | "extensions"
  | "team_collab"
  | "monitoring"
  | "advanced_diff"
  | "shared_query_history"
  | "basic_roles_permissions"
  | "workspace_subdomain"
  | "priority_execution"
  | "advanced_monitoring"
  | "role_based_access"
  | "audit_logs"
  | "shared_ai_context"
  | "custom_domain"
  | "advanced_compliance"
  | "dedicated_instance"
  | "sla"
  | "priority_support"
  | "custom_integrations";

// ─── Tier limits ──────────────────────────────────────────────────────────────

/**
 * Per-tier numeric limits.
 * NEVER hardcode these values. Always derive from /billing/limits or /billing/plans.
 * They can change without a frontend deployment.
 */
export interface TierLimits {
  connections: number;
  backups: number;
  backup_retention_days: number;
  workspace_members: number;
  saved_queries: number;
  ai_requests_per_day: number;
  streaming_rows: number;
  query_timeout_seconds: number;
  /**
   * Present on enterprise tier only — signals limits are contractually negotiated.
   * Render "Custom" for all limit fields in the Enterprise pricing card.
   */
  contact_sales?: true;
}

// ─── GET /billing/plans ───────────────────────────────────────────────────────

export interface CurrencyPrice {
  amount_minor: number; // In kobo (NGN) or cents (USD)
  display: string; // Pre-formatted: "₦17,000" or "$12.00"
  currency: Currency;
}

export interface PlanDefinition {
  tier: Tier;
  prices: Record<Currency, CurrencyPrice>;
  limits: TierLimits;
  features: FeatureFlag[];
}

export interface PlansResponse {
  supported_currencies: Currency[];
  plans: PlanDefinition[];
}

/**
 * IMPORTANT: amount_minor === 0 can mean two different things:
 *   explorer tier → actually free
 *   enterprise tier → contact sales (check contact_sales:true in limits, or tier === "enterprise")
 * Never show a "Buy Now" button for enterprise — always route to /billing/contact-sales.
 */

// ─── GET /billing/me ──────────────────────────────────────────────────────────

export interface BillingMeResponse {
  tier: Tier;
  workspace_id: string;
  status: SubscriptionStatus;
  /**
   * null = user has never paid. Currency picker is still unlocked.
   * Set = lock all checkout flows to this currency.
   */
  billing_currency: Currency | null;
  /**
   * null for explorer/free tier.
   * Check this before calling a subscription "expired" on cancelled status.
   * Downgrade only happens after current_period_end passes (backend enforces).
   */
  current_period_end: string | null; // ISO-8601
  /**
   * null if not cancelled.
   * status:"cancelled" + future current_period_end = access still active (grace period).
   */
  cancelled_at: string | null; // ISO-8601
}

/**
 * CANCELLED SUBSCRIPTION NOTE:
 *   status:"cancelled" does NOT mean lost access.
 *   Check current_period_end. If in the future → user still has full access.
 *   Show "Cancelled — access until [date]" banner, not an error state.
 */

// ─── POST /billing/checkout ───────────────────────────────────────────────────

export interface CheckoutRequest {
  /**
   * Only "builder", "team", "mega_team" are purchasable.
   * "explorer" = free, "enterprise" = contact sales.
   * Validate tier in UI before calling — backend also enforces.
   */
  tier: "builder" | "team" | "mega_team";
  /**
   * If billing_currency is already set on the account → use that value.
   * The backend will 422 if currency mismatches an existing billing_currency.
   */
  currency: Currency;
  /**
   * Full URL Flutterwave will redirect to after payment.
   * Must be a valid URL on your domain.
   * Recommended: "https://app.calyphant.com/billing/return?workspace_id=..."
   */
  redirect_url: string;
  /**
   * Required for "team" and "mega_team" tiers.
   * Must be a workspace where the caller is owner/admin.
   * null for "builder" (personal tier).
   */
  workspace_id: string | null;
}

export interface CheckoutResponse {
  /** Redirect the user to this URL immediately after receiving it. */
  payment_link: string;
  /**
   * Calyphant's transaction reference.
   * Store in sessionStorage before redirecting — correlate on return page.
   */
  tx_ref: string;
  /** Full units (not minor). For display reference only. */
  amount: number;
  amount_display: string;
  currency: Currency;
}

/**
 * CHECKOUT REDIRECT FLOW:
 *   1. Call POST /billing/checkout.
 *   2. Store tx_ref in sessionStorage.
 *   3. Immediately redirect to payment_link — no delay or confirmation.
 *   4. On return page: DO NOT assume success from Flutterwave URL params alone.
 *   5. Poll GET /billing/me every 2 s for up to 30 s (15 retries) to confirm tier change.
 *   6. If timeout: "Payment received, may take a moment to reflect." (not an error)
 *
 * Flutterwave return URL query params:
 *   status       = "successful" | "cancelled" | "failed"
 *   tx_ref       = matches the tx_ref stored before redirect
 *   transaction_id = Flutterwave's own transaction ID
 */

// ─── POST /billing/webhook ────────────────────────────────────────────────────

/**
 * POST /billing/webhook
 * Called by Flutterwave — NOT the frontend.
 * Excluded from OpenAPI schema. Never call from browser clients.
 * Frontend detects upgrade via: polling /billing/me OR billing_plan_upgraded notification.
 */

// ─── GET /billing/invoices ────────────────────────────────────────────────────

export interface Invoice {
  id: string;
  amount_minor: number;
  /** Always use this for display — never reconstruct from amount_minor. */
  amount_display: string;
  currency: Currency;
  /** Always "successful" — failed payments are not stored. */
  status: "successful";
  tier: Tier;
  created_at: string; // ISO-8601 UTC
}

export interface InvoicesResponse {
  invoices: Invoice[];
}

/**
 * Sorted newest-first (API returns in this order already).
 * Empty array → "No payments yet." empty state.
 * amount_minor:0 invoices are valid (admin overrides) — display "₦0" or "$0.00".
 */

// ─── GET /billing/limits ──────────────────────────────────────────────────────

export interface LimitsResponse {
  tier: Tier;
  limits: TierLimits;
  features: FeatureFlag[];
}

/**
 * Call on dashboard mount. Cache for the session.
 * This is the AUTHORITATIVE source for feature gating throughout the app.
 * Resolves workspace tier over user tier — always correct for the active workspace.
 *
 * Cross-domain billing errors to handle globally:
 *   402 → show <UpgradePrompt> modal immediately, include which limit was hit
 *   429 from /ai/* with "Insufficient AI quota" → show quota widget from GET /ai/quota
 */

// ─── GET /billing/contact-sales ──────────────────────────────────────────────

export interface ContactSalesResponse {
  tier: "enterprise";
  checkout_enabled: false;
  message: string;
  email: string;
}

/**
 * Render Enterprise card with "Contact Sales" CTA.
 * Never show a "Buy Now" button for enterprise — checkout_enabled is always false.
 */

// ─── Subscription state machine ───────────────────────────────────────────────

/**
 * UNSUBSCRIBED (explorer, billing_currency: null)
 *   → User clicks upgrade → CHECKOUT_INITIATED
 *   → Redirect to Flutterwave → PAYMENT_PENDING
 *   → Return to redirect_url → POLLING (/billing/me every 2s, max 30s)
 *     → tier changed → ACTIVE
 *     → timeout, tier unchanged → PAYMENT_UNCERTAIN (show manual refresh prompt)
 *
 * ACTIVE (builder/team/mega_team, status: "active")
 *   → Cancelled → CANCELLED
 *   → Grace period ends → DOWNGRADED → UNSUBSCRIBED
 *
 * CANCELLED (status: "cancelled", cancelled_at set, current_period_end: future)
 *   → Show "Cancelled — access until [date]" banner
 *   → current_period_end passes → DOWNGRADED → UNSUBSCRIBED
 */

// ─── API client ───────────────────────────────────────────────────────────────

const BASE = "/api/v1";

async function billingFetch<T>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  if (!res.ok) {
    const err: ApiError = await res.json();
    throw err;
  }

  return res.json() as Promise<T>;
}

export const billingApi = {
  /**
   * GET /billing/plans
   *
   * No auth required — safe to call from public/marketing pages.
   * currency toggle: read prices[selectedCurrency].display for display.
   * enterprise tier: check contact_sales:true in limits or tier==="enterprise" — route to contact-sales.
   * Lock currency toggle if billing_currency is already set on the user's account.
   */
  getPlans(): Promise<PlansResponse> {
    return billingFetch(`${BASE}/billing/plans`);
  },

  /**
   * GET /billing/me
   *
   * Call on every billing page mount and after returning from Flutterwave redirect.
   * Do NOT cache aggressively — this is the source of truth for current tier/status.
   *
   * After a successful upgrade: also call POST /auth/refresh with workspace_id
   * to update the JWT tier claim immediately.
   */
  getMe(): Promise<BillingMeResponse> {
    return billingFetch(`${BASE}/billing/me`);
  },

  /**
   * POST /billing/checkout
   *
   * Immediately redirect to `response.payment_link`.
   * Store `response.tx_ref` in sessionStorage before redirecting.
   *
   * Validation to perform BEFORE calling:
   *   - tier must be "builder", "team", or "mega_team"
   *   - workspace_id required for "team" and "mega_team"
   *   - user must be workspace owner/admin for team plans
   *   - currency must match billing_currency if already set
   */
  checkout(body: CheckoutRequest): Promise<CheckoutResponse> {
    return billingFetch(`${BASE}/billing/checkout`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  /**
   * GET /billing/invoices
   *
   * Always use amount_display for the amount cell.
   * All invoices returned in one call (no pagination currently).
   */
  getInvoices(): Promise<InvoicesResponse> {
    return billingFetch(`${BASE}/billing/invoices`);
  },

  /**
   * GET /billing/limits
   *
   * Call on dashboard mount. Cache for the session.
   * Use `features` array to conditionally show/hide UI sections.
   * Use `limits` for progress indicators ("8 / 10 connections used").
   */
  getLimits(): Promise<LimitsResponse> {
    return billingFetch(`${BASE}/billing/limits`);
  },

  /**
   * GET /billing/contact-sales
   *
   * No auth required.
   * Render Enterprise card with "Contact Sales" CTA (mailto or contact form).
   */
  getContactSales(): Promise<ContactSalesResponse> {
    return billingFetch(`${BASE}/billing/contact-sales`);
  },
};