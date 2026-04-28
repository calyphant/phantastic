/**
 * src/lib/api/platform/notifications.ts
 *
 * Notifications domain API client.
 *
 * BASE URL  : /api/v1
 * PREFIX    : /notifications
 * AUTH      : Bearer JWT — all endpoints
 *
 * THREE DELIVERY CHANNELS (backend-managed — frontend cannot change routing):
 *   In-App Inbox   → REST (this file)
 *   Toast          → WebSocket (/teams/workspaces/{id}/ws) — ephemeral, not in REST
 *   Email          → Celery → SendPulse — opt-out via PATCH /users/me/preferences
 *
 * KEY CONTRACTS:
 *   - Pinned notifications always appear first, regardless of sort order.
 *   - Soft-delete = archive (reversible). Hard-delete = permanent (no undo).
 *   - High-priority events (security, billing) bypass email opt-out and rate limits.
 *   - Duplicate non-critical events are suppressed for 5 min server-side.
 *     Do NOT assume 1:1 event-to-notification mapping.
 *   - Backend writes inbox first, then fires WS + email asynchronously.
 *     A WS toast may arrive 1–2 s before GET /notifications shows the item.
 *
 * POLLING:
 *   Prefer WebSocket `ui_toast` events to trigger refetches over interval polling.
 *   If WS unavailable: poll /notifications/unread-count every 60 s.
 *   NEVER poll below 30 s interval.
 *
 * OPTIMISTIC UPDATES:
 *   All mutations (read, pin, archive, restore) must be applied optimistically.
 *   Revert local state and show an error toast if the server returns an error.
 */

// ─── Notification object ──────────────────────────────────────────────────────

/**
 * All valid notification kind strings.
 *
 * Channel matrix (In-App / Email / Toast):
 *   user_verify_email      → No  / Yes / No   — system-mandatory, not in inbox
 *   user_signup            → No  / Yes / No   — system-mandatory, not in inbox
 *   password_reset         → No  / Yes / No   — system-mandatory, not in inbox
 *   security_new_login     → Yes / Yes / No   — High priority, email non-opt-outable
 *   team_invite_received   → Yes / Yes / No   — High priority, email non-opt-outable
 *   team_invite_accepted   → Yes / No  / No   — Medium priority
 *   team_role_changed      → Yes / No  / No   — Medium priority
 *   db_connection_success  → No  / No  / Yes  — toast only, not in inbox
 *   db_connection_failed   → Yes / No  / Yes  — High priority
 *   schema_migration_success → Yes / No / No  — Medium priority
 *   schema_migration_failed  → Yes / Yes / No — High priority
 *   backup_completed       → Yes / No  / No   — Low priority
 *   backup_failed          → Yes / Yes / No   — High priority
 *   billing_plan_upgraded  → No  / Yes / No   — system-mandatory, not in inbox
 *   platform_update        → Yes / Yes / No   — Low priority
 */
export type NotificationKind =
  | "user_verify_email"
  | "user_signup"
  | "password_reset"
  | "security_new_login"
  | "team_invite_received"
  | "team_invite_accepted"
  | "team_role_changed"
  | "db_connection_success"
  | "db_connection_failed"
  | "schema_migration_success"
  | "schema_migration_failed"
  | "backup_completed"
  | "backup_failed"
  | "billing_plan_upgraded"
  | "platform_update";

/** Full notification object as returned by the API. */
export interface Notification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  /**
   * Absolute app path (e.g. "/dashboard/connections/abc/migrations").
   * If null → clicking only marks as read, no navigation.
   * Never construct this from `kind` alone — always use what the server provides.
   */
  action_url: string | null;
  read: boolean;
  is_pinned: boolean;
  created_at: string; // ISO-8601 UTC
  /** null = active. Non-null = archived (soft-deleted). */
  deleted_at: string | null;
}

// ─── Standard error envelope ──────────────────────────────────────────────────

export interface ApiError {
  error: string;
  code:
    | "HTTP_ERROR"
    | "VALIDATION_ERROR"
    | "NOT_FOUND"
    | "RATE_LIMITED"
    | "INTERNAL_ERROR";
  detail: unknown | null;
  request_id: string;
}

// ─── Response headers (present on all responses) ─────────────────────────────

/**
 * X-Request-ID  — UUID for request tracing. Log for support tickets.
 * X-Process-Time — Server processing time in ms.
 */

// ─── 4.1  GET /notifications ─────────────────────────────────────────────────

export interface ListNotificationsParams {
  /**
   * When true, returns only unread notifications.
   * Maps to "Unread Only" inbox view.
   * Default: false
   */
  unread_only?: boolean;
  /**
   * When true, includes soft-deleted (archived) items.
   * Use include_deleted=true + client-side filter (deleted_at != null) for Archive view.
   * Default: false
   */
  include_deleted?: boolean;
  /** Default: 50. Load-more pattern — append next page by incrementing offset. */
  limit?: number;
  offset?: number;
}

/**
 * Response is a plain array (no pagination wrapper).
 * Pinned items always appear first, then sorted by created_at descending.
 * Empty array is a valid success response.
 *
 * INBOX STATE MACHINE:
 *   Active Inbox → include_deleted:false (default)
 *   Archive/Trash → include_deleted:true + filter client-side for deleted_at != null
 *   Unread Only  → unread_only:true
 */
export type ListNotificationsResponse = Notification[];

// ─── 4.2  GET /notifications/unread-count ────────────────────────────────────

/**
 * Unread, non-archived notification count for the current user.
 * Pinned-but-read notifications do NOT count toward this total.
 * Never negative — 0 when empty.
 * Use to drive the bell badge/counter in nav.
 */
export interface UnreadCountResponse {
  unread: number;
}

// ─── 4.3  PATCH /notifications/{id}/read ─────────────────────────────────────

/**
 * Marks a single notification as read.
 * One-directional — there is no "mark as unread" endpoint.
 * Decrement unread count optimistically before the response arrives.
 * Marking read does NOT archive the notification.
 */
export interface MarkReadResponse {
  read: true;
}

// ─── 4.4  PATCH /notifications/{id}/pin ──────────────────────────────────────

/**
 * Pin or unpin a notification.
 * pin_state is a REQUIRED query parameter — not a body field.
 * Idempotent: pinning an already-pinned item returns 200.
 * Pinned notifications are never auto-archived by the deduplication system.
 */
export interface TogglePinParams {
  pin_state: boolean; // true = pin, false = unpin
}

export interface TogglePinResponse {
  is_pinned: boolean;
}

// ─── 4.5  DELETE /notifications/{id}  (soft delete / archive) ────────────────

/**
 * Moves notification to archive. Reversible via /restore.
 * THIS is the default "dismiss" action. Hard-delete is for archive/trash only.
 *
 * REQUIRED UX PATTERN:
 *   1. Optimistically remove from active inbox immediately.
 *   2. Show "Notification dismissed. [Undo]" toast.
 *   3. If user clicks Undo → call /restore.
 *   4. If toast auto-dismisses → item stays archived. No further action.
 *
 * NOTE: Does NOT auto-mark as read.
 * NOTE: Archiving a pinned notification does not clear is_pinned in DB,
 *       but it will not re-appear at top since it is excluded from default view.
 */
export interface ArchiveResponse {
  archived: true;
}

// ─── 4.6  PATCH /notifications/{id}/restore ──────────────────────────────────

/**
 * Undo a soft delete. Removes deleted_at timestamp.
 * Use this as the target of the "Undo" button after archive.
 */
export interface RestoreResponse {
  restored: true;
}

// ─── 4.7  DELETE /notifications/{id}/hard ────────────────────────────────────

/**
 * Permanent, irreversible deletion. No response body (204 No Content).
 * Only offer this action from the Archive/Trash view, NOT from the active inbox.
 * MUST be preceded by a confirmation dialog.
 *
 * "Empty trash" = call this once per item in archive view (no bulk endpoint).
 */
// Returns void (204)

// ─── WebSocket toast payload shape ───────────────────────────────────────────

export type ToastPriority = "High" | "Medium" | "Low";

/**
 * Payload emitted over workspace WebSocket as event type "ui_toast".
 * Ephemeral — never retrievable from REST API.
 *
 * Display rules:
 *   Low  → auto-dismiss 4 s, interruptible
 *   Medium → auto-dismiss 6 s, interruptible
 *   High → never auto-dismiss, manual dismiss required
 *
 * Max 3 toasts visible simultaneously. Queue additional ones.
 */
export interface WsToastPayload {
  event: "ui_toast";
  workspace_id: string;
  entity_id: string;
  meta: {
    title: string;
    body: string | null;
    kind: NotificationKind;
    priority: ToastPriority;
  };
}

// ─── Email preference keys ────────────────────────────────────────────────────

/**
 * Preference keys stored under `notifications` in PATCH /users/me/preferences.
 *
 * NEVER render toggles for these kinds (system-mandatory, cannot be disabled):
 *   user_verify_email, user_signup, password_reset, billing_plan_upgraded
 *
 * security_alerts row: show with lock icon + tooltip "Security alerts cannot be disabled."
 *
 * Granular toggles must be disabled (greyed) when the master `email` or `in_app` toggle is off.
 */
export interface NotificationPreferences {
  email: boolean; // master email toggle
  in_app: boolean; // master in-app toggle
  team_activity: boolean; // team_invite_accepted, team_role_changed
  schema_migrations: boolean; // schema_migration_success, schema_migration_failed
  backup_alerts: boolean; // backup_completed, backup_failed
  billing_alerts: boolean; // no opt-outable events currently
  platform_updates: boolean; // platform_update
  security_alerts: boolean; // security_new_login (shown as locked in UI)
}

// ─── API client ───────────────────────────────────────────────────────────────

const BASE = "/api/v1";

async function notificationsFetch<T>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  if (!res.ok) {
    const err: ApiError = await res.json();
    throw err;
  }

  // 204 No Content
  if (res.status === 204) return undefined as unknown as T;

  return res.json() as Promise<T>;
}

function notificationsUrl(
  path: string,
  params?: Record<string, string | number | boolean>
): string {
  const url = new URL(
    `${BASE}/notifications/${path}`,
    typeof window !== "undefined" ? window.location.origin : "http://localhost"
  );
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  }
  return url.pathname + url.search;
}

export const notificationsApi = {
  /**
   * GET /notifications
   *
   * Refetch triggers:
   *   - App load
   *   - User opens notification panel/page
   *   - WebSocket `ui_toast` arrives (1 s debounce then refetch unread-count)
   *   - After any mutation (optimistic update + server confirm)
   *
   * Do NOT poll below 30 s interval. Prefer WS-triggered refetches.
   */
  list(params?: ListNotificationsParams): Promise<ListNotificationsResponse> {
    const p: Record<string, string | number | boolean> = {};
    if (params?.unread_only) p.unread_only = params.unread_only;
    if (params?.include_deleted) p.include_deleted = params.include_deleted;
    if (params?.limit !== undefined) p.limit = params.limit;
    if (params?.offset !== undefined) p.offset = params.offset;
    return notificationsFetch(notificationsUrl("", p));
  },

  /**
   * GET /notifications/unread-count
   *
   * Drives the bell badge. Call on app load + after WS events.
   */
  getUnreadCount(): Promise<UnreadCountResponse> {
    return notificationsFetch(`${BASE}/notifications/unread-count`);
  },

  /**
   * PATCH /notifications/{id}/read
   *
   * Decrement unread count optimistically before awaiting response.
   * Does NOT archive.
   */
  markRead(notificationId: string): Promise<MarkReadResponse> {
    return notificationsFetch(`${BASE}/notifications/${notificationId}/read`, {
      method: "PATCH",
    });
  },

  /**
   * PATCH /notifications/{id}/pin?pin_state=true|false
   *
   * Apply optimistically. Revert on error.
   */
  togglePin(
    notificationId: string,
    params: TogglePinParams
  ): Promise<TogglePinResponse> {
    return notificationsFetch(
      notificationsUrl(`${notificationId}/pin`, { pin_state: params.pin_state })
    );
  },

  /**
   * DELETE /notifications/{id}
   *
   * Soft delete (archive). Show undo toast for ~5 s after success.
   * Apply optimistically — remove from active inbox immediately.
   */
  archive(notificationId: string): Promise<ArchiveResponse> {
    return notificationsFetch(`${BASE}/notifications/${notificationId}`, {
      method: "DELETE",
    });
  },

  /**
   * PATCH /notifications/{id}/restore
   *
   * Undo target for the archive action.
   * Re-insert item at original position in the list.
   */
  restore(notificationId: string): Promise<RestoreResponse> {
    return notificationsFetch(
      `${BASE}/notifications/${notificationId}/restore`,
      { method: "PATCH" }
    );
  },

  /**
   * DELETE /notifications/{id}/hard
   *
   * Permanent deletion — returns 204 No Content.
   * Only call from Archive/Trash view.
   * MUST be preceded by a confirmation dialog.
   * "Empty trash" = call once per item (no bulk endpoint).
   */
  hardDelete(notificationId: string): Promise<void> {
    return notificationsFetch(`${BASE}/notifications/${notificationId}/hard`, {
      method: "DELETE",
    });
  },
};