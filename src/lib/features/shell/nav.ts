import ActivityIcon from "@lucide/svelte/icons/activity";
import ArchiveIcon from "@lucide/svelte/icons/archive";
import BellIcon from "@lucide/svelte/icons/bell";
import BlocksIcon from "@lucide/svelte/icons/blocks";
import Building2Icon from "@lucide/svelte/icons/building-2";
import CreditCardIcon from "@lucide/svelte/icons/credit-card";
import DatabaseIcon from "@lucide/svelte/icons/database";
import FileClockIcon from "@lucide/svelte/icons/file-clock";
import FlagIcon from "@lucide/svelte/icons/flag";
import GaugeIcon from "@lucide/svelte/icons/gauge";
import GitBranchIcon from "@lucide/svelte/icons/git-branch";
import HeartPulseIcon from "@lucide/svelte/icons/heart-pulse";
import HouseIcon from "@lucide/svelte/icons/house";
import KeyRoundIcon from "@lucide/svelte/icons/key-round";
import LayoutGridIcon from "@lucide/svelte/icons/layout-grid";
import LifeBuoyIcon from "@lucide/svelte/icons/life-buoy";
import Link2Icon from "@lucide/svelte/icons/link-2";
import NetworkIcon from "@lucide/svelte/icons/network";
import PuzzleIcon from "@lucide/svelte/icons/puzzle";
import ReceiptIcon from "@lucide/svelte/icons/receipt";
import RocketIcon from "@lucide/svelte/icons/rocket";
import ScrollTextIcon from "@lucide/svelte/icons/scroll-text";
import SettingsIcon from "@lucide/svelte/icons/settings";
import ShieldIcon from "@lucide/svelte/icons/shield";
import SlidersHorizontalIcon from "@lucide/svelte/icons/sliders-horizontal";
import TableIcon from "@lucide/svelte/icons/table";
import TerminalIcon from "@lucide/svelte/icons/terminal";
import UserIcon from "@lucide/svelte/icons/user";
import UserRoundCogIcon from "@lucide/svelte/icons/user-round-cog";
import UsersIcon from "@lucide/svelte/icons/users";
import WalletIcon from "@lucide/svelte/icons/wallet";
import type { Component } from "svelte";
import type { Action } from "#lib/domain/access/actions.ts";
import { can, type AccessContext } from "#lib/domain/access/can.ts";
import { m } from "#paraglide/messages.js";
import { pageExists, pathOf, type RouteId } from "./routes.ts";

// The sidebar entries for each level of the console (F1), held in one module so one test reads
// them all. An entry names its page by route id; it is shown only when that page exists and, in a
// workspace, when `can()` lets the viewer read what it leads to.

export type NavLevel =
  "account" | "workspace" | "workspace_settings" | "connection" | "admin" | "support_session";

export interface NavEntry {
  id: string;
  label: () => string;
  icon: Component;
  /** The page this entry opens. */
  route: RouteId;
  /** The read the viewer needs; asked through `can()` (F2). */
  action?: Action;
  /** Not for share-link guests, who hold no membership. */
  memberOnly?: true;
  /** The entry stays current on every page under this route (a section with its own tabs). */
  section?: RouteId;
  /**
   * The page that must exist for the entry to show, when `route` only redirects to it (as
   * `/schema` redirects to `/schema/[schema]`) and so has no page file of its own.
   */
  page?: RouteId;
}

export interface NavGroup {
  id: string;
  /** A heading over the group; the first group of a level usually has none. */
  label?: () => string;
  entries: NavEntry[];
}

const WS = "/w/[workspaceId]";
const CONN = `${WS}/c/[connectionId]`;

export const NAV: Readonly<Record<NavLevel, NavGroup[]>> = {
  account: [
    {
      id: "main",
      entries: [
        {
          id: "workspaces",
          label: m.nav_workspaces,
          icon: LayoutGridIcon,
          route: "/(account)/workspaces",
        },
        {
          id: "notifications",
          label: m.nav_notifications,
          icon: BellIcon,
          route: "/(account)/notifications",
        },
      ],
    },
    {
      id: "account",
      label: m.nav_group_account,
      entries: [
        {
          id: "profile",
          label: m.nav_profile,
          icon: UserIcon,
          route: "/(account)/account/profile",
        },
        {
          id: "security",
          label: m.nav_security,
          icon: ShieldIcon,
          route: "/(account)/account/security",
        },
        {
          id: "preferences",
          label: m.nav_preferences,
          icon: SlidersHorizontalIcon,
          route: "/(account)/account/preferences",
        },
        {
          id: "api-keys",
          label: m.nav_api_keys,
          icon: KeyRoundIcon,
          route: "/(account)/account/api-keys",
        },
        {
          id: "billing",
          label: m.nav_billing,
          icon: CreditCardIcon,
          route: "/(account)/account/billing",
        },
      ],
    },
  ],
  workspace: [
    {
      id: "main",
      entries: [
        { id: "home", label: m.nav_home, icon: HouseIcon, route: WS, action: "workspace.read" },
        {
          id: "connections",
          label: m.nav_connections,
          icon: DatabaseIcon,
          route: `${WS}/connections`,
          // The new-connection form is part of the list's section (task 39: its tab title).
          section: `${WS}/connections`,
          action: "connections.read",
        },
        {
          id: "members",
          label: m.nav_members,
          icon: UsersIcon,
          route: `${WS}/members`,
          memberOnly: true,
        },
        {
          id: "share-links",
          label: m.nav_share_links,
          icon: Link2Icon,
          route: `${WS}/share-links`,
          action: "share_links.manage",
        },
        {
          id: "audit",
          label: m.nav_audit,
          icon: ScrollTextIcon,
          route: `${WS}/audit`,
          action: "audit.read",
        },
        {
          id: "settings",
          label: m.nav_settings,
          icon: SettingsIcon,
          // `settings` itself only redirects to its first tab.
          route: `${WS}/settings/general`,
          section: `${WS}/settings`,
          memberOnly: true,
        },
      ],
    },
  ],
  // The settings tabs (task 35). The later ones appear when their pages exist (Phases 6, 8, 9).
  workspace_settings: [
    {
      id: "main",
      entries: [
        {
          id: "general",
          label: m.settings_general,
          icon: SettingsIcon,
          route: `${WS}/settings/general`,
          memberOnly: true,
        },
        {
          id: "security",
          label: m.settings_security,
          icon: ShieldIcon,
          route: `${WS}/settings/security`,
          action: "workspace.security_policy",
        },
        {
          id: "api-keys",
          label: m.settings_api_keys,
          icon: KeyRoundIcon,
          route: `${WS}/settings/api-keys`,
          action: "workspace.api_keys",
        },
        {
          id: "support-access",
          label: m.settings_support_access,
          icon: LifeBuoyIcon,
          route: `${WS}/settings/support-access`,
          action: "support_access.manage",
        },
        {
          id: "environments",
          label: m.settings_environments,
          icon: GitBranchIcon,
          route: `${WS}/settings/environments`,
          // D28: admin to change, viewer to read — the tab is a read, so every member sees it
          // and the page itself gates the write controls.
          action: "migration.read",
        },
        {
          id: "backup-storage",
          label: m.settings_backup_storage,
          icon: ArchiveIcon,
          route: `${WS}/settings/backup-storage`,
          action: "backups.admin",
        },
        {
          id: "billing",
          label: m.settings_billing,
          icon: CreditCardIcon,
          route: `${WS}/settings/billing`,
          action: "billing.manage",
        },
      ],
    },
  ],
  connection: [
    {
      id: "main",
      entries: [
        {
          id: "overview",
          label: m.nav_overview,
          icon: GaugeIcon,
          route: CONN,
          action: "connections.read",
        },
        {
          id: "tables",
          label: m.nav_tables,
          icon: TableIcon,
          route: `${CONN}/tables`,
          // A table's grid sits under the list, so Tables stays current there.
          section: `${CONN}/tables`,
          action: "rows.read",
        },
        {
          id: "schema",
          label: m.nav_schema,
          icon: NetworkIcon,
          route: `${CONN}/schema`,
          // `/schema` redirects to the chosen schema (Phase 5 D1); the list is the page.
          page: `${CONN}/schema/[schema]`,
          section: `${CONN}/schema`,
          action: "schema.read",
        },
        {
          id: "extensions",
          label: m.nav_extensions,
          icon: PuzzleIcon,
          route: `${CONN}/extensions`,
          action: "schema.read",
        },
        {
          id: "query",
          label: m.nav_query,
          icon: TerminalIcon,
          route: `${CONN}/query`,
          action: "query.run",
        },
        {
          id: "migrations",
          label: m.nav_migrations,
          icon: GitBranchIcon,
          route: `${CONN}/migrations`,
          section: `${CONN}/migrations`,
          action: "migration.read",
        },
        {
          id: "backups",
          label: m.nav_backups,
          icon: ArchiveIcon,
          route: `${CONN}/backups`,
          action: "backups.read",
        },
        {
          id: "monitoring",
          label: m.nav_monitoring,
          icon: ActivityIcon,
          route: `${CONN}/monitoring`,
          action: "monitoring.read",
        },
        {
          id: "settings",
          label: m.nav_settings,
          icon: SettingsIcon,
          route: `${CONN}/settings`,
          memberOnly: true,
        },
      ],
    },
  ],
  admin: [
    {
      id: "main",
      entries: [{ id: "overview", label: m.nav_overview, icon: GaugeIcon, route: "/admin" }],
    },
    {
      id: "people",
      label: m.nav_group_people,
      entries: [{ id: "users", label: m.nav_users, icon: UsersIcon, route: "/admin/people/users" }],
    },
    {
      id: "tenants",
      label: m.nav_group_tenants,
      entries: [
        {
          id: "workspaces",
          label: m.nav_workspaces,
          icon: Building2Icon,
          route: "/admin/tenants/workspaces",
        },
        {
          id: "connections",
          label: m.nav_connections,
          icon: DatabaseIcon,
          route: "/admin/tenants/connections",
        },
        {
          id: "migrations",
          label: m.nav_migrations,
          icon: GitBranchIcon,
          route: "/admin/tenants/migrations",
        },
      ],
    },
    {
      id: "support",
      label: m.nav_group_support,
      entries: [
        {
          id: "access",
          label: m.nav_support_access,
          icon: LifeBuoyIcon,
          route: "/admin/support/access",
        },
        {
          id: "session",
          label: m.nav_support_session,
          icon: BlocksIcon,
          route: "/admin/support/session",
        },
        {
          id: "recovery",
          label: m.nav_support_recovery,
          icon: UserRoundCogIcon,
          route: "/admin/support/recovery",
        },
      ],
    },
    {
      id: "billing",
      label: m.nav_group_billing,
      entries: [
        {
          id: "invoices",
          label: m.nav_invoices,
          icon: ReceiptIcon,
          route: "/admin/billing/invoices",
        },
        {
          id: "payments",
          label: m.nav_payments,
          icon: WalletIcon,
          route: "/admin/billing/payments",
        },
        { id: "rollout", label: m.nav_rollout, icon: RocketIcon, route: "/admin/billing/rollout" },
      ],
    },
    {
      id: "platform",
      label: m.nav_group_platform,
      entries: [
        {
          id: "health",
          label: m.nav_health,
          icon: HeartPulseIcon,
          route: "/admin/platform/health",
        },
        { id: "flags", label: m.nav_flags, icon: FlagIcon, route: "/admin/platform/flags" },
        {
          id: "settings",
          label: m.nav_settings,
          icon: SettingsIcon,
          route: "/admin/platform/settings",
        },
        {
          id: "extensions",
          label: m.nav_extensions,
          icon: PuzzleIcon,
          route: "/admin/platform/extensions",
        },
      ],
    },
    {
      id: "audit",
      entries: [{ id: "audit", label: m.nav_audit, icon: FileClockIcon, route: "/admin/audit" }],
    },
  ],
  support_session: [
    {
      id: "main",
      entries: [
        { id: "overview", label: m.nav_overview, icon: GaugeIcon, route: "/admin/support/session" },
        {
          id: "connections",
          label: m.nav_connections,
          icon: DatabaseIcon,
          route: "/admin/support/session/connections",
        },
        {
          id: "migrations",
          label: m.nav_migrations,
          icon: GitBranchIcon,
          route: "/admin/support/session/migrations",
        },
        {
          id: "backups",
          label: m.nav_backups,
          icon: ArchiveIcon,
          route: "/admin/support/session/backups",
        },
      ],
    },
  ],
};

export interface NavContext {
  /** The route parameters the entries fill in (`workspaceId`, `connectionId`). */
  params: Readonly<Record<string, string | undefined>>;
  /** Who is asking, in a workspace. `null` outside one, where no entry has an action. */
  access: AccessContext | null;
  /** The route id of the page on screen, to mark the current entry. */
  current: string | null;
}

export interface NavItem {
  id: string;
  label: string;
  icon: Component;
  href: string;
  current: boolean;
}

export interface NavSection {
  id: string;
  label: string | null;
  items: NavItem[];
}

function visible(entry: NavEntry, ctx: NavContext, pages?: ReadonlySet<RouteId>): boolean {
  if (!pageExists(entry.page ?? entry.route, pages)) return false;
  if (entry.memberOnly && (ctx.access === null || ctx.access.guest)) return false;
  if (!entry.action) return true;
  // Nothing to ask with means nothing to show: an entry with an action never opens unasked (F2).
  if (ctx.access === null) return false;
  return can(entry.action, ctx.access).allowed;
}

/** The sections the sidebar shows for a level: groups with nothing visible are left out. */
export function navFor(
  level: NavLevel,
  ctx: NavContext,
  pages?: ReadonlySet<RouteId>
): NavSection[] {
  return NAV[level]
    .map((group) => ({
      id: group.id,
      label: group.label?.() ?? null,
      items: group.entries
        .filter((entry) => visible(entry, ctx, pages))
        .map((entry) => ({
          id: entry.id,
          label: entry.label(),
          icon: entry.icon,
          href: pathOf(entry.route, ctx.params),
          current:
            ctx.current === entry.route ||
            (entry.section !== undefined && (ctx.current?.startsWith(entry.section) ?? false)),
        })),
    }))
    .filter((section) => section.items.length > 0);
}
