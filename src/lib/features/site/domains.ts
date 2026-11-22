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
import type { RouteId } from "#lib/features/shell/routes.ts";
import { m } from "#paraglide/messages.js";

type Icon = Component<{ class?: string; "aria-hidden"?: boolean | "true" }>;

/** One part of the product as the public site presents it: what having it means, not how it works. */
export interface SiteDomain {
  id: string;
  /** The domain's own discovery page. The home page links to it only once the page exists. */
  route: RouteId;
  icon: Icon;
  name: () => string;
  headline: () => string;
  body: () => string;
}

/**
 * The domains in the order the home page tells them (`plan/marketing/usp-candidates.md`), two to a
 * chapter. Each line is a picked selling point, worded as a benefit.
 */
export const SITE_DOMAINS: readonly SiteDomain[] = [
  {
    id: "schema",
    route: "/(site)/product/schema",
    icon: NetworkIcon,
    name: m.home_schema_name,
    headline: m.home_schema_headline,
    body: m.home_schema_body,
  },
  {
    id: "tables",
    route: "/(site)/product/tables",
    icon: Table2Icon,
    name: m.home_tables_name,
    headline: m.home_tables_headline,
    body: m.home_tables_body,
  },
  {
    id: "migrations",
    route: "/(site)/product/migrations",
    icon: GitBranchIcon,
    name: m.home_migrations_name,
    headline: m.home_migrations_headline,
    body: m.home_migrations_body,
  },
  {
    id: "monitoring",
    route: "/(site)/product/monitoring",
    icon: ActivityIcon,
    name: m.home_monitoring_name,
    headline: m.home_monitoring_headline,
    body: m.home_monitoring_body,
  },
  {
    id: "ai",
    route: "/(site)/product/ai",
    icon: SparklesIcon,
    name: m.home_ai_name,
    headline: m.home_ai_headline,
    body: m.home_ai_body,
  },
  {
    id: "query",
    route: "/(site)/product/query",
    icon: SquareTerminalIcon,
    name: m.home_query_name,
    headline: m.home_query_headline,
    body: m.home_query_body,
  },
  {
    id: "backups",
    route: "/(site)/product/backups",
    icon: DatabaseBackupIcon,
    name: m.home_backups_name,
    headline: m.home_backups_headline,
    body: m.home_backups_body,
  },
  {
    id: "connections",
    route: "/(site)/product/connections",
    icon: PlugIcon,
    name: m.home_connections_name,
    headline: m.home_connections_headline,
    body: m.home_connections_body,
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

const domain = (id: string): SiteDomain => {
  const found = SITE_DOMAINS.find((candidate) => candidate.id === id);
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

/** Where the site sends people to sign in and to sign up, once Phase 1 builds those pages. */
export const SIGN_IN: RouteId = "/(public)/login";
export const SIGN_UP: RouteId = "/(public)/register";
