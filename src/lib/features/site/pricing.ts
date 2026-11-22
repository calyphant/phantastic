import { m } from "#paraglide/messages.js";

// The public price list, held here rather than read from `GET /billing/plans`: the site ships
// before the backend is live. Prices are the ones the previous site published. What each plan adds
// comes from the per-tier tables in the API docs: backups.md ("Tier limits", "Restore & Rewind
// Entitlements"), query.md ("Entitlements Engine"), tables.md (export "Tier limits"),
// monitoring.md ("Tier Gating"), connections.md (keep-alive) and teams.md (subdomains). When those
// change, this list changes with them.

export type Currency = "USD" | "NGN";
export const CURRENCIES: readonly Currency[] = ["USD", "NGN"];

export type PlanCode = "explorer" | "team" | "business" | "enterprise";

export interface SitePlan {
  code: PlanCode;
  name: () => string;
  audience: () => string;
  /** Monthly price in whole units per currency; `null` is free, `"contact"` is arranged by sales. */
  price: Record<Currency, number> | null | "contact";
  /** The plan the highlights build on ("Everything in Team, plus"), if any. */
  builds: PlanCode | null;
  highlights: readonly (() => string)[];
  /** Set apart on the page as the plan most teams want. */
  featured?: boolean;
}

export const SITE_PLANS: readonly SitePlan[] = [
  {
    code: "explorer",
    name: m.plan_explorer,
    audience: m.plan_explorer_for,
    price: null,
    builds: null,
    highlights: [
      m.pricing_hl_explorer_1,
      m.pricing_hl_explorer_2,
      m.pricing_hl_explorer_3,
      m.pricing_hl_explorer_4,
      m.pricing_hl_explorer_5,
      m.pricing_hl_explorer_6,
    ],
  },
  {
    code: "team",
    name: m.plan_team,
    audience: m.plan_team_for,
    price: { USD: 29, NGN: 34_800 },
    builds: "explorer",
    highlights: [
      m.pricing_hl_team_1,
      m.pricing_hl_team_2,
      m.pricing_hl_team_3,
      m.pricing_hl_team_4,
      m.pricing_hl_team_5,
      m.pricing_hl_team_6,
      m.pricing_hl_team_7,
    ],
    featured: true,
  },
  {
    code: "business",
    name: m.plan_business,
    audience: m.plan_business_for,
    price: { USD: 79, NGN: 94_800 },
    builds: "team",
    highlights: [
      m.pricing_hl_business_1,
      m.pricing_hl_business_2,
      m.pricing_hl_business_3,
      m.pricing_hl_business_4,
      m.pricing_hl_business_5,
      m.pricing_hl_business_6,
    ],
  },
  {
    code: "enterprise",
    name: m.plan_enterprise,
    audience: m.plan_enterprise_for,
    price: "contact",
    builds: "business",
    highlights: [
      m.pricing_hl_enterprise_1,
      m.pricing_hl_enterprise_2,
      m.pricing_hl_enterprise_3,
      m.pricing_hl_enterprise_4,
    ],
  },
];

/** A whole-unit price in its currency, with no decimals: "$29", "₦34,800". */
export function formatPrice(amount: number, currency: Currency, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 0,
  }).format(amount);
}
