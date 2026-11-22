import ActivityIcon from "@lucide/svelte/icons/activity";
import DatabaseBackupIcon from "@lucide/svelte/icons/database-backup";
import EyeOffIcon from "@lucide/svelte/icons/eye-off";
import GitBranchIcon from "@lucide/svelte/icons/git-branch";
import LockIcon from "@lucide/svelte/icons/lock";
import NetworkIcon from "@lucide/svelte/icons/network";
import PlugIcon from "@lucide/svelte/icons/plug";
import ScrollTextIcon from "@lucide/svelte/icons/scroll-text";
import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
import SparklesIcon from "@lucide/svelte/icons/sparkles";
import SquareTerminalIcon from "@lucide/svelte/icons/square-terminal";
import Table2Icon from "@lucide/svelte/icons/table-2";
import type { Component } from "svelte";
import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
import { m } from "#paraglide/messages.js";

type Icon = Component<{ class?: string; "aria-hidden"?: boolean | "true" }>;

/** A selling point on a domain's page, from the picks in `plan/marketing/usp-candidates.md`. */
export interface SiteUsp {
  /** The candidate's id in the picks list, lower-cased (`mo3` is Mo3). */
  id: string;
  title: () => string;
  body: () => string;
  /** The plan the whole point depends on. A point true on every plan carries none. */
  plan?: "team" | "business";
}

/** One part of the product as the public site presents it: what having it means, not how it works. */
export interface SiteDomain {
  id: string;
  icon: Icon;
  name: () => string;
  headline: () => string;
  body: () => string;
  /** The domain page's own heading and lead, broader than the one point the home page tells. */
  heading: () => string;
  lead: () => string;
  points: readonly SiteUsp[];
}

/** Every domain's discovery page, one route filled in per domain. */
export const DOMAIN_PAGE: RouteId = "/(site)/product/[domain]";
/** The page that lists every domain. */
export const PRODUCT_PAGE: RouteId = "/(site)/product";

/** A domain's page, or `null` while this build has no domain pages (F1, no 404s). */
export const domainHref = (domain: SiteDomain): string | null =>
  pageExists(DOMAIN_PAGE) ? pathOf(DOMAIN_PAGE, { domain: domain.id }) : null;

// The picked points per domain, in page order. Monitoring starts at Team and its health score at
// Business (monitoring.md, "Tier Gating"). C2 holds on every plan in part, so its wording names the
// plan for the part that needs one instead of tagging the whole point.
const POINTS = {
  schema: [
    { id: "s1", title: m.usp_s1_title, body: m.usp_s1_body },
    { id: "s2", title: m.usp_s2_title, body: m.usp_s2_body },
    { id: "s3", title: m.usp_s3_title, body: m.usp_s3_body },
    { id: "s4", title: m.usp_s4_title, body: m.usp_s4_body },
    { id: "s6", title: m.usp_s6_title, body: m.usp_s6_body },
  ],
  tables: [
    { id: "t1", title: m.usp_t1_title, body: m.usp_t1_body },
    { id: "t2", title: m.usp_t2_title, body: m.usp_t2_body },
    { id: "t4", title: m.usp_t4_title, body: m.usp_t4_body },
    { id: "t5", title: m.usp_t5_title, body: m.usp_t5_body },
    { id: "t6", title: m.usp_t6_title, body: m.usp_t6_body },
  ],
  migrations: [
    { id: "m1", title: m.usp_m1_title, body: m.usp_m1_body },
    { id: "m2", title: m.usp_m2_title, body: m.usp_m2_body },
    { id: "m3", title: m.usp_m3_title, body: m.usp_m3_body },
    { id: "m4", title: m.usp_m4_title, body: m.usp_m4_body },
    { id: "m6", title: m.usp_m6_title, body: m.usp_m6_body },
  ],
  monitoring: [
    { id: "mo1", title: m.usp_mo1_title, body: m.usp_mo1_body, plan: "business" },
    { id: "mo2", title: m.usp_mo2_title, body: m.usp_mo2_body, plan: "business" },
    { id: "mo3", title: m.usp_mo3_title, body: m.usp_mo3_body, plan: "team" },
    { id: "mo5", title: m.usp_mo5_title, body: m.usp_mo5_body, plan: "team" },
    { id: "mo7", title: m.usp_mo7_title, body: m.usp_mo7_body, plan: "team" },
  ],
  ai: [
    { id: "a1", title: m.usp_a1_title, body: m.usp_a1_body },
    { id: "a2", title: m.usp_a2_title, body: m.usp_a2_body },
    { id: "a4", title: m.usp_a4_title, body: m.usp_a4_body },
    { id: "a5", title: m.usp_a5_title, body: m.usp_a5_body },
  ],
  query: [
    { id: "q1", title: m.usp_q1_title, body: m.usp_q1_body },
    { id: "q2", title: m.usp_q2_title, body: m.usp_q2_body },
    { id: "q3", title: m.usp_q3_title, body: m.usp_q3_body },
    { id: "q5", title: m.usp_q5_title, body: m.usp_q5_body },
  ],
  backups: [
    { id: "b1", title: m.usp_b1_title, body: m.usp_b1_body },
    { id: "b2", title: m.usp_b2_title, body: m.usp_b2_body },
    { id: "b3", title: m.usp_b3_title, body: m.usp_b3_body },
    { id: "b4", title: m.usp_b4_title, body: m.usp_b4_body },
    { id: "b5", title: m.usp_b5_title, body: m.usp_b5_body, plan: "team" },
  ],
  connections: [
    { id: "c1", title: m.usp_c1_title, body: m.usp_c1_body },
    { id: "c2", title: m.usp_c2_title, body: m.usp_c2_body },
    { id: "c3", title: m.usp_c3_title, body: m.usp_c3_body },
    { id: "c4", title: m.usp_c4_title, body: m.usp_c4_body },
  ],
  security: [
    { id: "sec1", title: m.usp_sec1_title, body: m.usp_sec1_body },
    { id: "sec2", title: m.usp_sec2_title, body: m.usp_sec2_body },
    { id: "sec4", title: m.usp_sec4_title, body: m.usp_sec4_body },
    { id: "sec6", title: m.usp_sec6_title, body: m.usp_sec6_body },
    { id: "sec7", title: m.usp_sec7_title, body: m.usp_sec7_body },
  ],
} satisfies Record<string, readonly SiteUsp[]>;

/**
 * The domains in the order the home page tells them (`plan/marketing/usp-candidates.md`), two to a
 * chapter. Each line is a picked selling point, worded as a benefit.
 */
export const SITE_DOMAINS: readonly SiteDomain[] = [
  {
    id: "schema",
    icon: NetworkIcon,
    name: m.home_schema_name,
    headline: m.home_schema_headline,
    body: m.home_schema_body,
    heading: m.product_schema_heading,
    lead: m.product_schema_lead,
    points: POINTS.schema,
  },
  {
    id: "tables",
    icon: Table2Icon,
    name: m.home_tables_name,
    headline: m.home_tables_headline,
    body: m.home_tables_body,
    heading: m.product_tables_heading,
    lead: m.product_tables_lead,
    points: POINTS.tables,
  },
  {
    id: "migrations",
    icon: GitBranchIcon,
    name: m.home_migrations_name,
    headline: m.home_migrations_headline,
    body: m.home_migrations_body,
    heading: m.product_migrations_heading,
    lead: m.product_migrations_lead,
    points: POINTS.migrations,
  },
  {
    id: "monitoring",
    icon: ActivityIcon,
    name: m.home_monitoring_name,
    headline: m.home_monitoring_headline,
    body: m.home_monitoring_body,
    heading: m.product_monitoring_heading,
    lead: m.product_monitoring_lead,
    points: POINTS.monitoring,
  },
  {
    id: "ai",
    icon: SparklesIcon,
    name: m.home_ai_name,
    headline: m.home_ai_headline,
    body: m.home_ai_body,
    heading: m.product_ai_heading,
    lead: m.product_ai_lead,
    points: POINTS.ai,
  },
  {
    id: "query",
    icon: SquareTerminalIcon,
    name: m.home_query_name,
    headline: m.home_query_headline,
    body: m.home_query_body,
    heading: m.product_query_heading,
    lead: m.product_query_lead,
    points: POINTS.query,
  },
  {
    id: "backups",
    icon: DatabaseBackupIcon,
    name: m.home_backups_name,
    headline: m.home_backups_headline,
    body: m.home_backups_body,
    heading: m.product_backups_heading,
    lead: m.product_backups_lead,
    points: POINTS.backups,
  },
  {
    id: "connections",
    icon: PlugIcon,
    name: m.home_connections_name,
    headline: m.home_connections_headline,
    body: m.home_connections_body,
    heading: m.product_connections_heading,
    lead: m.product_connections_lead,
    points: POINTS.connections,
  },
];

/** A chapter of the home page: two domains, told together, in the sequence above. */
export interface SiteChapter {
  id: "structure" | "changes" | "answers" | "keeping";
  title: () => string;
  body: () => string;
  /** Names the chapter's illustration for assistive technology. */
  label: () => string;
  domains: readonly [SiteDomain, SiteDomain];
}

/**
 * Security is not a domain the home page tells in a chapter: it runs through all of them. It still
 * has its own product page, after the eight.
 */
export const SECURITY_DOMAIN: SiteDomain = {
  id: "security",
  icon: ShieldCheckIcon,
  name: m.product_security_name,
  headline: m.product_security_headline,
  body: m.product_security_body,
  heading: m.product_security_heading,
  lead: m.product_security_lead,
  points: POINTS.security,
};

/** Every product page, in the order the menu, the index and "Next" walk them. */
export const PRODUCT_DOMAINS: readonly SiteDomain[] = [...SITE_DOMAINS, SECURITY_DOMAIN];

/** The domain a page's `[domain]` parameter names, or `undefined` for one the site does not have. */
export const findDomain = (id: string): SiteDomain | undefined =>
  PRODUCT_DOMAINS.find((candidate) => candidate.id === id);

const domain = (id: string): SiteDomain => {
  const found = findDomain(id);
  if (!found) throw new Error(`unknown site domain "${id}"`);
  return found;
};

export const SITE_CHAPTERS: readonly SiteChapter[] = [
  {
    id: "structure",
    title: m.home_ch_structure_title,
    body: m.home_ch_structure_body,
    label: m.home_ch_structure_label,
    domains: [domain("schema"), domain("tables")],
  },
  {
    id: "changes",
    title: m.home_ch_changes_title,
    body: m.home_ch_changes_body,
    label: m.home_ch_changes_label,
    domains: [domain("migrations"), domain("monitoring")],
  },
  {
    id: "answers",
    title: m.home_ch_answers_title,
    body: m.home_ch_answers_body,
    label: m.home_ch_answers_label,
    domains: [domain("ai"), domain("query")],
  },
  {
    id: "keeping",
    title: m.home_ch_keeping_title,
    body: m.home_ch_keeping_body,
    label: m.home_ch_keeping_label,
    domains: [domain("backups"), domain("connections")],
  },
];

/** A point the security section makes, across every domain. */
export interface SitePoint {
  id: string;
  icon: Icon;
  title: () => string;
  body: () => string;
}

export const SITE_SECURITY: readonly SitePoint[] = [
  { id: "privacy", icon: LockIcon, title: m.home_privacy_title, body: m.home_privacy_body },
  {
    id: "support",
    icon: ShieldCheckIcon,
    title: m.home_support_title,
    body: m.home_support_body,
  },
  {
    id: "sensitive",
    icon: EyeOffIcon,
    title: m.home_sensitive_title,
    body: m.home_sensitive_body,
  },
  { id: "audit", icon: ScrollTextIcon, title: m.home_audit_title, body: m.home_audit_body },
];

/** The public pages beyond the product tour. */
export const PRICING_PAGE: RouteId = "/(site)/pricing";
export const PRIVACY_PAGE: RouteId = "/(site)/privacy";
export const TERMS_PAGE: RouteId = "/(site)/terms";

/** Where the site sends people to sign in and to sign up, once Phase 1 builds those pages. */
export const SIGN_IN: RouteId = "/(public)/login";
export const SIGN_UP: RouteId = "/(public)/register";
