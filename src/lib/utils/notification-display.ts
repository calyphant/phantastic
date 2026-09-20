import type { NotificationKind } from "$lib/api/types";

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

const kindIconOverride: Partial<Record<string, string>> = {
  connection_baseline_automatic_failed: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2"/><path d="M4.8 4.8l4.4 4.4M9.2 4.8l-4.4 4.4" stroke="var(--error)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
  connection_baseline_retry_failed: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2"/><path d="M4.8 4.8l4.4 4.4M9.2 4.8l-4.4 4.4" stroke="var(--error)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
  connection_baseline_reonboard_failed: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2"/><path d="M4.8 4.8l4.4 4.4M9.2 4.8l-4.4 4.4" stroke="var(--error)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
  connection_baseline_anchor_required: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5L12.5 3.7v3.1c0 3.3-2.3 5.9-5.5 6.7-3.2-.8-5.5-3.4-5.5-6.7V3.7L7 1.5z" stroke="var(--warning)" stroke-width="1.1" stroke-linejoin="round"/><path d="M7 6v2.5M7 10.5v.5" stroke="var(--warning)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
};

export const categoryIcon: Record<NotificationCategory, string> = {
  security: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5l4.5 1.8v3.2c0 3-1.9 4.9-4.5 5.8-2.6-.9-4.5-2.8-4.5-5.8V3.3L7 1.5z" stroke="var(--error)" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
  team: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="6" cy="4" r="2.5" stroke="var(--pulse)" stroke-width="1.2"/><path d="M1 12.5a5 5 0 0 1 10 0" stroke="var(--pulse)" stroke-width="1.2" stroke-linecap="round"/><path d="M10 7l1.5 1.5L13 6" stroke="var(--success)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  connection: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="4" cy="4" r="2" stroke="var(--dv-relation)" stroke-width="1.2"/><circle cx="10" cy="10" r="2" stroke="var(--dv-relation)" stroke-width="1.2"/><path d="M5.5 5.5l3 3" stroke="var(--dv-relation)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
  migration: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="1" width="5" height="5" rx="1" stroke="var(--dv-table)" stroke-width="1.2"/><rect x="8" y="1" width="5" height="5" rx="1" stroke="var(--dv-column)" stroke-width="1.2"/><rect x="1" y="8" width="5" height="5" rx="1" stroke="var(--dv-index)" stroke-width="1.2"/><rect x="8" y="8" width="5" height="5" rx="1" stroke="var(--dv-relation)" stroke-width="1.2"/></svg>`,
  backup: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5v7M4 5.5l3 3 3-3M2 11.5h10" stroke="var(--brand)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  billing: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="3" width="12" height="8" rx="1.2" stroke="var(--success)" stroke-width="1.2"/><path d="M1 6h12" stroke="var(--success)" stroke-width="1.2"/></svg>`,
  platform: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5.5" stroke="var(--warning)" stroke-width="1.2"/><path d="M7 4.5v3l2 1.2" stroke="var(--warning)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  admin: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="2.5" y="2.5" width="9" height="9" rx="1.5" stroke="var(--text-muted)" stroke-width="1.2"/><path d="M4.5 7h5M7 4.5v5" stroke="var(--text-muted)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
  default: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5" stroke="var(--brand)" stroke-width="1.2"/></svg>`,
};

export function kindColor(kind: NotificationKind, cat: NotificationCategory): string {
  return kindColorOverride[String(kind)] ?? categoryColor[cat];
}

export function kindIcon(kind: NotificationKind, cat: NotificationCategory): string {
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
