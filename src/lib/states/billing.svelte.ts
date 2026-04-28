/**
 * src/lib/states/billing.svelte.ts
 *
 * Billing state: current subscription, tier limits, plans list, and checkout flow.
 *
 * ── Loading strategy ──────────────────────────────────────────────────────────
 * Call billingState.load(token) once from the workspace layout or billing settings
 * page. The state is intentionally coarse — all three API calls fire in parallel
 * via Promise.all so the UI gets everything it needs in a single round-trip.
 *
 * ── Derived UI helpers ────────────────────────────────────────────────────────
 * isAtLimit(resource)  → true when the user has hit their tier ceiling.
 *                        Drive the "Upgrade" nudge UI from this.
 * canUpgrade           → true when tier is not already enterprise.
 *
 * ── Checkout flow ─────────────────────────────────────────────────────────────
 * 1. Call initiateCheckout(tier, currency, redirectUrl, workspaceId).
 * 2. Redirect the user to the returned payment_link.
 * 3. Flutterwave webhook fires → backend upgrades tier → broadcasts
 *    `billing_plan_upgraded` WS event.
 * 4. Listen for that WS event in presence.svelte.ts and call billingState.load()
 *    again to refresh the subscription view.
 *
 * ── Enterprise ────────────────────────────────────────────────────────────────
 * loadContactSales() is separate and cheap — call it when rendering the
 * enterprise plan card rather than on every billing page load.
 */

import type {
  BillingSubscription,
  BillingLimits,
  BillingPlan,
  BillingCurrency,
  CheckoutResponse,
  ContactSalesResponse,
  UserTier,
} from "$lib/api/types.js";

// Tier ordering for upgrade eligibility
const TIER_ORDER: UserTier[] = ["explorer", "builder", "team", "mega_team", "enterprise"];

export const billingState = $state({
  subscription: null as BillingSubscription | null,
  limits: null as BillingLimits | null,
  plans: [] as BillingPlan[],
  contactSales: null as ContactSalesResponse | null,

  loading: false,
  checkoutPending: false,
  error: null as string | null,
  lastLoadedAt: null as number | null,

  // ── Derived helpers ────────────────────────────────────────────────────

  get currentTier(): UserTier {
    return billingState.subscription?.tier ?? "explorer";
  },

  get canUpgrade(): boolean {
    const idx = TIER_ORDER.indexOf(billingState.currentTier);
    return idx < TIER_ORDER.length - 1;
  },

  /**
   * Returns true when the user is at or over the limit for the given resource.
   * Drive the "Upgrade" nudge badge from this.
   *
   * resource matches the keys of BillingPlanLimits:
   *   "connections" | "backups" | "ai_requests_per_day" | "workspace_members" | ...
   */
  isAtLimit(resource: string, currentCount: number): boolean {
    if (!billingState.limits) return false;
    const limit = (billingState.limits.limits as Record<string, number>)[resource];
    if (typeof limit !== "number") return false;
    return currentCount >= limit;
  },

  /** True when a subscription is active (not cancelled, not past_due). */
  get isActive(): boolean {
    return billingState.subscription?.status === "active";
  },

  // ── Load ──────────────────────────────────────────────────────────────

  /**
   * Load subscription, limits, and plans in parallel.
   * Safe to call on every billing page mount — debounced by lastLoadedAt (30s).
   */
  async load(token: string, force = false): Promise<void> {
    const STALE_MS = 30_000;
    if (
      !force &&
      billingState.lastLoadedAt &&
      Date.now() - billingState.lastLoadedAt < STALE_MS
    ) {
      return;
    }

    billingState.loading = true;
    billingState.error = null;
    try {
      const { billing } = await import("$lib/api/index.js");
      const [subResult, limitsResult, plansResult] = await Promise.all([
        billing.getCurrentSubscription({ token }),
        billing.getBillingLimits({ token }),
        billing.listPlans(),
      ]);

      if (subResult.ok) billingState.subscription = subResult.data;
      if (limitsResult.ok) billingState.limits = limitsResult.data;
      if (plansResult.ok) billingState.plans = plansResult.data.plans;

      // Surface any error — prefer the most important (subscription)
      if (!subResult.ok) billingState.error = subResult.error.error;
      else if (!limitsResult.ok) billingState.error = limitsResult.error.error;

      billingState.lastLoadedAt = Date.now();
    } finally {
      billingState.loading = false;
    }
  },

  // ── Checkout ──────────────────────────────────────────────────────────

  /**
   * Initiate checkout. On success, redirect user to payment_link.
   * Returns the CheckoutResponse so the caller can redirect.
   * The tier upgrade happens server-side after Flutterwave webhook fires.
   */
  async checkout(
    tier: UserTier,
    currency: BillingCurrency,
    redirectUrl: string,
    token: string,
    workspaceId?: string
  ): Promise<CheckoutResponse | null> {
    billingState.checkoutPending = true;
    billingState.error = null;
    try {
      const { billing } = await import("$lib/api/index.js");
      const result = await billing.initiateCheckout(
        { tier, currency, redirect_url: redirectUrl, workspace_id: workspaceId ?? null },
        { token }
      );
      if (result.ok) return result.data;
      billingState.error = result.error.error;
      return null;
    } finally {
      billingState.checkoutPending = false;
    }
  },

  // ── Enterprise ────────────────────────────────────────────────────────

  /**
   * Load enterprise contact details for the "Talk to Sales" CTA.
   * No auth required — safe to call from the public pricing page.
   */
  async loadContactSales(): Promise<void> {
    const { billing } = await import("$lib/api/index.js");
    const result = await billing.contactSales();
    if (result.ok) billingState.contactSales = result.data;
  },

  // ── Refresh after WS event ────────────────────────────────────────────

  /**
   * Called by presence.svelte.ts on `billing_plan_upgraded` WS event.
   * Forces a reload to pick up the new tier.
   */
  invalidate(token: string): void {
    void billingState.load(token, /* force */ true);
  },
});