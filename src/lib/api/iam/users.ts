/**
 * @module users
 *
 * API client for /api/v1/users — the Calyphant users domain.
 *
 * Architecture notes:
 * - All endpoints require a valid JWT access token in Authorization: Bearer.
 * - The user object and preferences should live in a single global reactive
 *   store (fetched once in the root authenticated layout, never re-fetched
 *   per-component). Use the re-fetch triggers defined on each function instead.
 * - `tier` from GET /users/me gates ALL premium feature visibility. Do not
 *   rely solely on the JWT claim — the JWT tier may lag behind after a payment.
 *   Re-fetch /users/me after a payment confirmation redirect.
 * - PATCH /users/me/preferences uses deep-merge on the server. Sending
 *   `{ updates: { notifications: { email: false } } }` leaves all other
 *   notification keys intact.
 * - DELETE /users/me is irreversible. PII is anonymised immediately.
 *   Requires multi-step confirmation UI before calling.
 */

// ─── Base ────────────────────────────────────────────────────────────────────

const BASE = "/api/v1/users";

// ─── Shared error shapes (same envelope as auth domain) ──────────────────────

export interface ApiError {
  error: string;
  code:
    | "HTTP_ERROR"
    | "VALIDATION_ERROR"
    | "UNAUTHENTICATED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "RATE_LIMITED"
    | "INTERNAL_ERROR";
  detail: FieldError[] | Record<string, unknown> | null;
  request_id: string;
}

export interface FieldError {
  field: string;   // e.g. "body → full_name"
  message: string;
  type: string;
}

export type UsersResult<T> =
  | { ok: true; data: T; requestId: string }
  | { ok: false; error: ApiError; requestId: string };

// ─── Domain types ─────────────────────────────────────────────────────────────

/**
 * All billing tiers in ascending order.
 * Use this union everywhere tier comparisons are made — never raw strings.
 */
export type BillingTier =
  | "explorer"
  | "builder"
  | "team"
  | "mega_team"
  | "enterprise";

/**
 * The authenticated user profile (GET /users/me and PATCH /users/me responses).
 *
 * `full_name`  — may be null. Never required for display.
 * `avatar_url` — may be null. Fall back to initials-based generated avatar.
 * `tier`       — source of truth for feature gating. Prefer this over JWT claim
 *                after any payment event.
 * `is_verified`— always true here. Unverified users cannot reach this endpoint.
 */
export interface UserProfile {
  id: string;            // UUID
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  tier: BillingTier;
  is_verified: boolean;
  created_at: string;    // ISO-8601
}

export type ThemePreference = "light" | "dark" | "system";

/**
 * Full preferences object. Always returned complete by the server —
 * missing user-specific keys are filled with defaults server-side.
 * The frontend must NOT apply its own defaults.
 *
 * `query_limit` — legacy display preference only. Do NOT use to gate query
 *                 submissions. Actual limits are enforced by billing tier.
 *
 * `notifications.security_alerts` at high priority are sent regardless of
 * this preference — the server only respects it for lower-priority variants.
 */
export interface UserPreferences {
  theme: ThemePreference;
  default_schema: string;
  query_limit: number;
  auto_save_queries: boolean;
  show_row_counts: boolean;
  notifications: {
    email: boolean;
    in_app: boolean;
    security_alerts: boolean;
    team_activity: boolean;
    schema_migrations: boolean;
    backup_alerts: boolean;
    billing_alerts: boolean;
    platform_updates: boolean;
  };
}

export interface ApiKey {
  id: string;                     // UUID
  name: string;
  preview: string;                // First 16 chars + "..." — full key is NEVER stored
  last_used_at: string | null;    // ISO-8601 or null if never used
  expires_at: string | null;      // ISO-8601 or null for non-expiring
  created_at: string;             // ISO-8601
}

/**
 * Returned ONLY by POST /users/me/api-keys.
 * `key` is the full raw secret — it is NEVER available again after this response.
 * The UI MUST display it immediately in a modal with a copy button and an
 * explicit user acknowledgement before dismissal.
 */
export interface CreatedApiKey {
  id: string;
  name: string;
  key: string;      // Full secret. One-time reveal only.
  preview: string;
  warning: string;  // "Save this key now. It will not be shown again."
}

// ─── Internal fetch helper ───────────────────────────────────────────────────

async function usersFetch<T>(
  path: string,
  options: RequestInit,
  accessToken: string
): Promise<UsersResult<T>> {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...options.headers,
    },
  });

  const requestId = res.headers.get("X-Request-ID") ?? "unknown";

  if (res.status === 204) {
    return { ok: true, data: null as T, requestId };
  }

  const json = await res.json();

  if (res.ok) {
    return { ok: true, data: json as T, requestId };
  }

  return { ok: false, error: json as ApiError, requestId };
}

// ─── Type guards ─────────────────────────────────────────────────────────────

export function isValidationError(
  error: ApiError
): error is ApiError & { detail: FieldError[] } {
  return Array.isArray(error.detail);
}

// ─── GET /users/me ────────────────────────────────────────────────────────────

/**
 * Returns the authenticated user's profile.
 *
 * Re-fetch triggers:
 *   - After PATCH /users/me succeeds
 *   - After POST /auth/refresh succeeds (tier may have changed via payment webhook)
 *   - On tab refocus after ≥ 10 minutes of inactivity
 *
 * On 401: attempt token refresh. On second 401, force logout.
 * On 404: user was soft-deleted since token was issued. Force logout immediately.
 */
export async function getMe(
  accessToken: string
): Promise<UsersResult<UserProfile>> {
  return usersFetch<UserProfile>("/me", { method: "GET" }, accessToken);
}

// ─── PATCH /users/me ─────────────────────────────────────────────────────────

/**
 * All fields optional — send only what changed.
 * Send `null` for `full_name` or `avatar_url` to explicitly clear the value.
 */
export interface UpdateProfileRequest {
  full_name?: string | null;   // max 120 chars; null clears
  avatar_url?: string | null;  // must be a valid URL; null clears
}

/**
 * Updates the user's profile. Returns the full updated profile on 200.
 *
 * On 401: attempt refresh, then retry.
 * On 404: rare race condition (account deleted) — force logout.
 * On 422: map `detail[].field` to the corresponding form field.
 */
export async function updateMe(
  body: UpdateProfileRequest,
  accessToken: string
): Promise<UsersResult<UserProfile>> {
  return usersFetch<UserProfile>(
    "/me",
    { method: "PATCH", body: JSON.stringify(body) },
    accessToken
  );
}

// ─── DELETE /users/me ────────────────────────────────────────────────────────

/**
 * Permanently soft-deletes the account. Marks inactive and anonymises all PII.
 * This action CANNOT be undone.
 *
 * Required before calling: multi-step confirmation UI must collect explicit
 * acknowledgement (type email or "DELETE") — a single confirm dialog is not enough.
 *
 * On 204: clear ALL tokens and local state, redirect to marketing homepage.
 * On 401: attempt refresh, show confirmation again, then retry.
 *
 * Do NOT allow UI retry after a 204 response.
 */
export async function deleteMe(
  accessToken: string
): Promise<UsersResult<null>> {
  return usersFetch<null>("/me", { method: "DELETE" }, accessToken);
}

// ─── GET /users/me/preferences ───────────────────────────────────────────────

/**
 * Returns the full preferences object with server-applied defaults for any
 * keys the user has not explicitly set.
 *
 * This is fetched once in the root authenticated layout and stored globally.
 * Apply `theme` to the document root immediately on receipt.
 *
 * Re-fetch triggers:
 *   - Initial mount of the authenticated layout (only once)
 *   - After PATCH /users/me/preferences succeeds (or use the returned body directly)
 *   - Do NOT poll this endpoint.
 */
export async function getPreferences(
  accessToken: string
): Promise<UsersResult<UserPreferences>> {
  return usersFetch<UserPreferences>(
    "/me/preferences",
    { method: "GET" },
    accessToken
  );
}

// ─── PATCH /users/me/preferences ─────────────────────────────────────────────

/**
 * Deep-merge update: nested objects (`notifications`) are merged, not replaced.
 * Sending `{ updates: { notifications: { email: false } } }` only changes
 * `email` — all other notification keys remain unchanged.
 *
 * Returns the full merged preferences object on 200.
 *
 * UI contract:
 * - Debounce at least 500ms before sending (rapid toggle → single request).
 * - Apply optimistic UI update immediately; rollback on error.
 * - Theme changes must be applied to the document root before the PATCH
 *   response arrives (optimistic).
 */
export interface UpdatePreferencesRequest {
  updates: Partial<Omit<UserPreferences, "notifications">> & {
    notifications?: Partial<UserPreferences["notifications"]>;
  };
}

export async function updatePreferences(
  body: UpdatePreferencesRequest,
  accessToken: string
): Promise<UsersResult<UserPreferences>> {
  return usersFetch<UserPreferences>(
    "/me/preferences",
    { method: "PATCH", body: JSON.stringify(body) },
    accessToken
  );
}

// ─── GET /users/me/api-keys ──────────────────────────────────────────────────

/**
 * Lists all active (non-revoked) API keys for the authenticated user.
 *
 * `preview` is the only key representation available after creation.
 * The full raw key is available ONCE — only in the POST 201 response.
 *
 * Visually distinguish expired keys (where `expires_at` is in the past)
 * with a muted style and an "Expired" badge.
 */
export interface ListApiKeysResponse {
  api_keys: ApiKey[];
}

export async function listApiKeys(
  accessToken: string
): Promise<UsersResult<ListApiKeysResponse>> {
  return usersFetch<ListApiKeysResponse>(
    "/me/api-keys",
    { method: "GET" },
    accessToken
  );
}

// ─── POST /users/me/api-keys ─────────────────────────────────────────────────

export interface CreateApiKeyRequest {
  name: string;                   // 1–120 chars, required
  expires_at?: string | null;     // ISO-8601 datetime, or null/omit for no expiry
}

/**
 * Creates a new API key.
 *
 * CRITICAL: The `key` field in the 201 response is the only time the full
 * secret is ever available. It is NEVER stored on the server.
 *
 * Required UI after 201:
 *   1. Open a modal displaying the full `key` with a copy-to-clipboard button.
 *   2. Show `warning` prominently: "Save this key now. It will not be shown again."
 *   3. Require explicit acknowledgement (checkbox: "I have copied my key") before
 *      the modal can be dismissed.
 *   4. Do NOT close the modal automatically.
 *
 * On 422: `name` is empty or exceeds 120 chars — show inline field error.
 */
export async function createApiKey(
  body: CreateApiKeyRequest,
  accessToken: string
): Promise<UsersResult<CreatedApiKey>> {
  return usersFetch<CreatedApiKey>(
    "/me/api-keys",
    { method: "POST", body: JSON.stringify(body) },
    accessToken
  );
}

// ─── DELETE /users/me/api-keys/{key_id} ──────────────────────────────────────

/**
 * Permanently revokes an API key. Any system using this key loses access immediately.
 *
 * Required before calling: confirmation dialog that names the key being deleted
 * and warns that dependent integrations will break immediately.
 *
 * On 204: remove the key from the list in the UI.
 * On 404: key not found or belongs to another user — show error, refresh the key list.
 */
export async function revokeApiKey(
  keyId: string,
  accessToken: string
): Promise<UsersResult<null>> {
  return usersFetch<null>(
    `/me/api-keys/${keyId}`,
    { method: "DELETE" },
    accessToken
  );
}