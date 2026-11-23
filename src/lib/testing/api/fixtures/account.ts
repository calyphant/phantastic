import type {
  ApiKeyItem,
  NotificationKind,
  NotificationResponse,
  PlatformAvatarResponse,
  PreferencesResponse,
  WorkspaceSlotBalanceResponse,
} from "#lib/api/generated/types.gen.ts";
import { workspaces } from "./teams.ts";

/** The defaults `GET /users/me/preferences` answers for a new account (users.md). */
export const defaultPreferences: PreferencesResponse = {
  theme: "system",
  default_schema: "public",
  auto_save_queries: true,
  show_row_counts: true,
  query_limit: 1000,
  notifications: {
    email: true,
    in_app: true,
    security_alerts: true,
    team_activity: true,
    schema_migrations: true,
    backup_alerts: true,
    billing_alerts: true,
    platform_updates: false,
  },
};

/** The platform set (`GET /users/avatar-options`). Images are inline so no test needs a network. */
const dot = (fill: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="${fill}"/></svg>`
  )}`;

export const avatarOptions: PlatformAvatarResponse[] = [
  { slug: "aurora", display_name: "Aurora", avatar_url: dot("#7c3aed") },
  { slug: "ember", display_name: "Ember", avatar_url: dot("#ea580c") },
  { slug: "tide", display_name: "Tide", avatar_url: dot("#0891b2") },
  { slug: "moss", display_name: "Moss", avatar_url: dot("#16a34a") },
];

/** A user with slots left: three in total, one owned workspace. */
export const slotsLeft: WorkspaceSlotBalanceResponse = {
  active_owned_workspace_count: 1,
  requires_onboarding: false,
  workspace_slots_remaining: 2,
  workspace_slots_total: 3,
};

/** A user with no slot left. */
export const noSlots: WorkspaceSlotBalanceResponse = {
  active_owned_workspace_count: 1,
  requires_onboarding: false,
  workspace_slots_remaining: 0,
  workspace_slots_total: 1,
};

/** Two active keys and one past its expiry, which the API still lists (users.md). */
export const apiKeys: ApiKeyItem[] = [
  {
    id: "key-ci",
    name: "CI deploys",
    preview: "cly_live_…4f2a",
    scope: "write",
    workspace_id: workspaces.owner.id,
    created_at: "2026-03-01T10:00:00Z",
    last_used_at: "2026-11-20T08:12:00Z",
    expires_at: null,
  },
  {
    id: "key-report",
    name: "Reporting",
    preview: "cly_live_…91bc",
    scope: "read",
    workspace_id: workspaces.admin.id,
    created_at: "2026-04-11T10:00:00Z",
    last_used_at: null,
    expires_at: "2027-04-11T10:00:00Z",
  },
  {
    id: "key-old",
    name: "Old laptop",
    preview: "cly_live_…0d0d",
    scope: "admin",
    workspace_id: "99999999-9999-4999-8999-999999999999",
    created_at: "2025-01-01T10:00:00Z",
    last_used_at: "2025-06-01T10:00:00Z",
    expires_at: "2026-01-01T10:00:00Z",
  },
];

const KINDS: NotificationKind[] = [
  "backup_completed",
  "schema_migration_failed",
  "team_invite_received",
  "billing_payment_succeeded",
  "security_new_login",
  "db_connection_failed",
];

/**
 * 120 notifications, newest first, as the API sorts them (pinned first). Rows 0 to 2 are pinned,
 * every third row is read, rows 100 to 109 are archived, row 5 has a kind from a newer server,
 * row 6 has no `action_url` and row 7 a hostile one.
 */
export function notificationRows(now = Date.parse("2026-11-22T12:00:00Z")): NotificationResponse[] {
  return Array.from({ length: 120 }, (_, i): NotificationResponse => {
    const kind = i === 5 ? ("quantum_flux_detected" as NotificationKind) : KINDS[i % KINDS.length];
    return {
      id: `n-${String(i).padStart(3, "0")}`,
      kind,
      title: i === 5 ? "Something new happened" : `Notification ${i + 1}`,
      body: i % 4 === 0 ? null : `Details for notification ${i + 1}.`,
      action_url:
        i === 6 ? null : i === 7 ? "https://evil.test/phish" : `/account/profile?from=${i}`,
      is_pinned: i < 3,
      read: i % 3 === 2,
      created_at: new Date(now - i * 37 * 60_000).toISOString(),
      deleted_at: i >= 100 && i < 110 ? new Date(now - i * 60_000).toISOString() : null,
    };
  });
}
