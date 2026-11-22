import { m } from "#paraglide/messages.js";

// The public price list, held here rather than read from `GET /billing/plans`: the site ships
// before the backend is live, and the page needs words and order the catalog does not carry. The
// figures are the ones the previous site published (phantastic.pages.dev/pricing, May 2026). When
// the catalog changes, this table changes with it.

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
    ],
  },
  {
    code: "enterprise",
    name: m.plan_enterprise,
    audience: m.plan_enterprise_for,
    price: "contact",
    builds: "business",
    highlights: [m.pricing_hl_enterprise_1, m.pricing_hl_enterprise_2, m.pricing_hl_enterprise_3],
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

/** One cell of the comparison: a count, a yes or no, or words. */
export type Cell = number | boolean | (() => string);

export interface CompareRow {
  id: string;
  label: () => string;
  /** Explorer, Team, Business, Enterprise, in that order. */
  cells: readonly [Cell, Cell, Cell, Cell];
}

export interface CompareGroup {
  id: string;
  title: () => string;
  rows: readonly CompareRow[];
}

export const COMPARISON: readonly CompareGroup[] = [
  {
    id: "usage",
    title: m.pricing_group_usage,
    rows: [
      { id: "connections", label: m.pricing_row_connections, cells: [2, 30, 100, 200] },
      { id: "members", label: m.pricing_row_members, cells: [2, 15, 50, 200] },
      {
        id: "backups",
        label: m.pricing_row_backups,
        cells: [m.pricing_val_backups_manual, 300, 1_500, 2_000],
      },
      {
        id: "ai",
        label: m.pricing_row_ai,
        cells: [
          m.pricing_val_ai_starter,
          m.pricing_val_ai_more,
          m.pricing_val_ai_most,
          m.pricing_val_custom,
        ],
      },
      {
        id: "timeout",
        label: m.pricing_row_timeout,
        cells: [
          m.pricing_val_timeout_60s,
          m.pricing_val_timeout_5m,
          m.pricing_val_timeout_10m,
          m.pricing_val_timeout_20m,
        ],
      },
    ],
  },
  {
    id: "safety",
    title: m.pricing_group_safety,
    rows: [
      { id: "restore", label: m.pricing_row_restore, cells: [false, true, true, true] },
      { id: "scheduled", label: m.pricing_row_scheduled, cells: [false, true, true, true] },
      { id: "history", label: m.pricing_row_history, cells: [false, true, true, true] },
      { id: "keep-alive", label: m.pricing_row_keep_alive, cells: [false, true, true, true] },
    ],
  },
  {
    id: "teams",
    title: m.pricing_group_teams,
    rows: [
      { id: "collaboration", label: m.pricing_row_collaboration, cells: [false, true, true, true] },
      { id: "diff", label: m.pricing_row_diff, cells: [false, false, true, true] },
      { id: "audit", label: m.pricing_row_audit, cells: [false, false, true, true] },
    ],
  },
  {
    id: "support",
    title: m.pricing_group_support,
    rows: [
      {
        id: "support",
        label: m.pricing_row_support,
        cells: [
          m.pricing_val_support_community,
          m.pricing_val_support_email,
          m.pricing_val_support_priority,
          m.pricing_val_support_sla,
        ],
      },
    ],
  },
];
