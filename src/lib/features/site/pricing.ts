import { m } from "#paraglide/messages.js";

// The public price list, held here rather than read from `GET /billing/plans`: the site ships
// before the backend is live. Every figure comes from the API docs, which win over anything the
// previous site said: prices and the per-tier table from what-is-calyphant.md ("Billing", "Running
// Queries"), backups and restores from backups.md ("Tier limits", "Restore & Rewind
// Entitlements"), monitoring from monitoring.md ("Tier Gating"), keep-alive from connections.md
// and subdomains from teams.md. When those change, this list changes with them.

export type Currency = "USD" | "NGN";
export const CURRENCIES: readonly Currency[] = ["USD", "NGN"];

export type PlanCode = "explorer" | "team" | "business" | "enterprise";

export type PlanPrice =
  | { kind: "free" }
  /** A monthly list price, in whole units per currency. */
  | { kind: "monthly"; amount: Record<Currency, number> }
  /** Sold through sales; the amount is where it starts. */
  | { kind: "sales"; from: Record<Currency, number> };

export interface SitePlan {
  code: PlanCode;
  name: () => string;
  audience: () => string;
  price: PlanPrice;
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
    price: { kind: "free" },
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
    price: { kind: "monthly", amount: { USD: 39, NGN: 46_800 } },
    builds: "explorer",
    highlights: [
      m.pricing_hl_team_1,
      m.pricing_hl_team_2,
      m.pricing_hl_team_3,
      m.pricing_hl_team_4,
      m.pricing_hl_team_5,
      m.pricing_hl_team_6,
    ],
    featured: true,
  },
  {
    code: "business",
    name: m.plan_business,
    audience: m.plan_business_for,
    price: { kind: "monthly", amount: { USD: 149, NGN: 178_800 } },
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
    price: { kind: "sales", from: { USD: 499, NGN: 598_800 } },
    builds: "business",
    highlights: [
      m.pricing_hl_enterprise_1,
      m.pricing_hl_enterprise_2,
      m.pricing_hl_enterprise_3,
      m.pricing_hl_enterprise_4,
    ],
  },
];

/** A whole-unit price in its currency, with no decimals: "$39", "₦46,800". */
export function formatPrice(amount: number, currency: Currency, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 0,
  }).format(amount);
}

type Unit = "day" | "hour" | "minute" | "second" | "gigabyte" | "terabyte";

/**
 * One cell of the comparison: a yes or no, a count, an amount in a unit, or words. `false` reads
 * as "not on this plan".
 */
export type Cell = boolean | number | { value: number; unit: Unit } | (() => string);

/** A cell as text, in the page's language: "14 days", "5 TB", "1,500". */
export function formatAmount(cell: number | { value: number; unit: Unit }, locale: string): string {
  if (typeof cell === "number") return new Intl.NumberFormat(locale).format(cell);
  const bytes = cell.unit === "gigabyte" || cell.unit === "terabyte";
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: cell.unit,
    unitDisplay: bytes ? "short" : "long",
  }).format(cell.value);
}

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

const days = (value: number) => ({ value, unit: "day" as const });
const unlimited = m.pricing_val_unlimited;

export const COMPARISON: readonly CompareGroup[] = [
  {
    id: "workspace",
    title: m.pricing_group_workspace,
    rows: [
      { id: "connections", label: m.pricing_row_connections, cells: [2, 30, 100, 200] },
      { id: "members", label: m.pricing_row_members, cells: [2, 15, 50, 200] },
      { id: "ai", label: m.pricing_row_ai, cells: [20, 500, 1_500, 10_000] },
      { id: "subdomain", label: m.pricing_row_subdomain, cells: [false, true, true, true] },
      { id: "keep-alive", label: m.pricing_row_keep_alive, cells: [false, true, true, true] },
    ],
  },
  {
    id: "query",
    title: m.pricing_group_query,
    rows: [
      {
        id: "timeout",
        label: m.pricing_row_timeout,
        cells: [
          { value: 60, unit: "second" },
          { value: 5, unit: "minute" },
          { value: 10, unit: "minute" },
          { value: 20, unit: "minute" },
        ],
      },
      {
        id: "rows",
        label: m.pricing_row_rows,
        cells: [50_000, 5_000_000, 20_000_000, 100_000_000],
      },
      {
        id: "export-rows",
        label: m.pricing_row_export_rows,
        cells: [10_000, 200_000, 500_000, 500_000],
      },
      { id: "imports", label: m.pricing_row_imports, cells: [1, 3, 5, 10] },
      {
        id: "import-rows",
        label: m.pricing_row_import_rows,
        cells: [10_000, 500_000, 2_000_000, 10_000_000],
      },
    ],
  },
  {
    id: "monitoring",
    title: m.pricing_group_monitoring,
    rows: [
      { id: "live", label: m.pricing_row_monitoring, cells: [false, true, true, true] },
      { id: "health", label: m.pricing_row_health, cells: [false, false, true, true] },
    ],
  },
  {
    id: "backups",
    title: m.pricing_group_backups,
    rows: [
      { id: "byo", label: m.pricing_row_byo, cells: [true, true, true, true] },
      { id: "kept", label: m.pricing_row_backups, cells: [10, 300, 1_500, 2_000] },
      {
        id: "storage",
        label: m.pricing_row_storage,
        cells: [
          { value: 1, unit: "gigabyte" },
          { value: 50, unit: "gigabyte" },
          { value: 500, unit: "gigabyte" },
          { value: 5, unit: "terabyte" },
        ],
      },
      {
        id: "retention",
        label: m.pricing_row_retention,
        cells: [days(14), days(90), days(180), days(365)],
      },
      {
        id: "schedule",
        label: m.pricing_row_schedule,
        cells: [
          false,
          { value: 6, unit: "hour" },
          { value: 1, unit: "hour" },
          { value: 15, unit: "minute" },
        ],
      },
      { id: "drills", label: m.pricing_row_drills, cells: [days(30), days(30), days(14), days(7)] },
      {
        id: "egress",
        label: m.pricing_row_egress,
        cells: [
          { value: 2, unit: "gigabyte" },
          { value: 100, unit: "gigabyte" },
          { value: 1, unit: "terabyte" },
          { value: 10, unit: "terabyte" },
        ],
      },
    ],
  },
  {
    id: "restore",
    title: m.pricing_group_restore,
    rows: [
      { id: "restores", label: m.pricing_row_restores, cells: [1, 2, 5, 10] },
      { id: "handpick", label: m.pricing_row_handpick, cells: [3, 25, 100, 500] },
      { id: "rewind", label: m.pricing_row_rewind, cells: [3, 20, unlimited, unlimited] },
      {
        id: "dry-run",
        label: m.pricing_row_dry_run,
        cells: [false, m.pricing_val_reversible, true, true],
      },
      { id: "force", label: m.pricing_row_force, cells: [false, false, true, true] },
    ],
  },
];
