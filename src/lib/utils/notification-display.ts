import type { NotificationKind } from "#lib/api/types.ts";
import type { Component } from "svelte";
import Bell from "@lucide/svelte/icons/bell";
import CircleX from "@lucide/svelte/icons/circle-x";
import CreditCard from "@lucide/svelte/icons/credit-card";
import DatabaseBackup from "@lucide/svelte/icons/database-backup";
import GitBranch from "@lucide/svelte/icons/git-branch";
import Megaphone from "@lucide/svelte/icons/megaphone";
import Plug from "@lucide/svelte/icons/plug";
import Shield from "@lucide/svelte/icons/shield";
import ShieldAlert from "@lucide/svelte/icons/shield-alert";
import Users from "@lucide/svelte/icons/users";
import Wrench from "@lucide/svelte/icons/wrench";

export type NotificationCategory =
  | "security"
  | "team"
  | "connection"
  | "migration"
  | "backup"
  | "billing"
  | "platform"
  | "admin"
  | "default";

export function categoryOf(kind: NotificationKind): NotificationCategory {
  const k = String(kind);
  if (k.startsWith("security_") || k.startsWith("password_") || k === "email_change")
    return "security";
  if (k.startsWith("team_")) return "team";
  if (k.startsWith("connection_baseline_") || k.startsWith("db_connection_")) return "connection";
  if (k.startsWith("schema_migration_")) return "migration";
  if (k.startsWith("backup_")) return "backup";
  if (k.startsWith("billing_")) return "billing";
  if (k.startsWith("admin_")) return "admin";
  if (k === "platform_update") return "platform";
  return "default";
}

export const categoryColor: Record<NotificationCategory, string> = {
  security: "var(--error)",
  team: "var(--pulse)",
  connection: "var(--dv-relation)",
  migration: "var(--dv-table)",
  backup: "var(--brand)",
  billing: "var(--success)",
  platform: "var(--warning)",
  admin: "var(--text-muted)",
  default: "var(--brand)",
};

export const categoryLabel: Record<NotificationCategory, string> = {
  security: "Security",
  team: "Team",
  connection: "Connections",
  migration: "Migrations",
  backup: "Backups",
  billing: "Billing",
  platform: "Platform",
  admin: "Admin",
  default: "General",
};

// Failure-toned overrides for specific kinds within the "connection" category —
// baseline failures should read as warnings, not the neutral connection blue.
const kindColorOverride: Partial<Record<string, string>> = {
  connection_baseline_automatic_failed: "var(--error)",
  connection_baseline_retry_failed: "var(--error)",
  connection_baseline_reonboard_failed: "var(--error)",
  connection_baseline_anchor_required: "var(--warning)",
};

export type NotificationIcon = Component<{ size?: number | string; color?: string }>;

const kindIconOverride: Partial<Record<string, NotificationIcon>> = {
  connection_baseline_automatic_failed: CircleX,
  connection_baseline_retry_failed: CircleX,
  connection_baseline_reonboard_failed: CircleX,
  connection_baseline_anchor_required: ShieldAlert,
};

export const categoryIcon: Record<NotificationCategory, NotificationIcon> = {
  security: Shield,
  team: Users,
  connection: Plug,
  migration: GitBranch,
  backup: DatabaseBackup,
  billing: CreditCard,
  platform: Megaphone,
  admin: Wrench,
  default: Bell,
};

export function kindColor(kind: NotificationKind, cat: NotificationCategory): string {
  return kindColorOverride[String(kind)] ?? categoryColor[cat];
}

export function kindIcon(kind: NotificationKind, cat: NotificationCategory): NotificationIcon {
  return kindIconOverride[String(kind)] ?? categoryIcon[cat];
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}
