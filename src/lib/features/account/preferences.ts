import type {
  NotificationPreferencesResponse,
  PreferencesResponse,
  PreferenceUpdates,
} from "#lib/api/index.ts";

// The preferences form holds only the keys this build knows, so a key from a newer server is
// neither shown nor sent back (C43); and a save sends only what changed, inside `updates`.

export const NOTIFICATION_KEYS = [
  "email",
  "in_app",
  "security_alerts",
  "team_activity",
  "schema_migrations",
  "backup_alerts",
  "billing_alerts",
  "platform_updates",
] as const satisfies readonly (keyof NotificationPreferencesResponse)[];

export type NotificationKey = (typeof NOTIFICATION_KEYS)[number];

export interface PreferencesDraft {
  theme: PreferencesResponse["theme"];
  default_schema: string;
  auto_save_queries: boolean;
  show_row_counts: boolean;
  notifications: Record<NotificationKey, boolean>;
}

/** The editable part of an answer; `query_limit` is read-only (D12) and unknown keys are dropped. */
export function draftOf(saved: PreferencesResponse): PreferencesDraft {
  return {
    theme: saved.theme,
    default_schema: saved.default_schema,
    auto_save_queries: saved.auto_save_queries,
    show_row_counts: saved.show_row_counts,
    notifications: Object.fromEntries(
      NOTIFICATION_KEYS.map((key) => [key, saved.notifications[key]])
    ) as Record<NotificationKey, boolean>,
  };
}

/** Only the changed keys, nested ones likewise; an empty object when nothing changed. */
export function preferencesPatch(
  saved: PreferencesResponse,
  draft: PreferencesDraft
): PreferenceUpdates {
  const patch: PreferenceUpdates = {};
  if (draft.theme !== saved.theme) patch.theme = draft.theme;
  if (draft.default_schema !== saved.default_schema) patch.default_schema = draft.default_schema;
  if (draft.auto_save_queries !== saved.auto_save_queries) {
    patch.auto_save_queries = draft.auto_save_queries;
  }
  if (draft.show_row_counts !== saved.show_row_counts)
    patch.show_row_counts = draft.show_row_counts;
  const notifications: Partial<Record<NotificationKey, boolean>> = {};
  for (const key of NOTIFICATION_KEYS) {
    if (draft.notifications[key] !== saved.notifications[key]) {
      notifications[key] = draft.notifications[key];
    }
  }
  if (Object.keys(notifications).length > 0) patch.notifications = notifications;
  return patch;
}

/** A PostgreSQL identifier the schema field accepts: 1 to 63 characters, no control characters. */
export function schemaProblem(value: string): "empty" | "too_long" | "characters" | null {
  if (value.length === 0) return "empty";
  if (value.length > 63) return "too_long";
  // eslint-disable-next-line no-control-regex -- control characters are what is refused
  if (/[\u0000-\u001f\u007f]/.test(value)) return "characters";
  return null;
}
