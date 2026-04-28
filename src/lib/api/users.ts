/**
 * src/lib/api/users.ts
 *
 * Current-user profile, preferences, and API key management.
 *
 * All routes require a valid access token.
 *
 * WARNING — API keys:
 *   The raw key string is only returned in the `POST /api-keys` response.
 *   It is NEVER returned again. The UI must display it immediately and
 *   instruct the user to save it. Subsequent calls return `preview` only.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  UserProfile,
  UpdateProfileParams,
  UserPreferences,
  UpdatePreferencesParams,
  ApiKeysResponse,
  CreatedApiKey,
  CreateApiKeyParams,
} from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

// ─── Profile ─────────────────────────────────────────────────────────────────

export function getProfile(opts: AuthOpts): Promise<ApiResult<UserProfile>> {
  return apiCall("/users/me", opts);
}

export function updateProfile(
  params: UpdateProfileParams,
  opts: AuthOpts
): Promise<ApiResult<UserProfile>> {
  return apiCall("/users/me", { method: "PATCH", body: params, ...opts });
}

/** Soft-deletes account (anonymises PII). IRREVERSIBLE. */
export function deleteAccount(opts: AuthOpts): Promise<ApiResult<undefined>> {
  return apiCall("/users/me", { method: "DELETE", ...opts });
}

// ─── Preferences ─────────────────────────────────────────────────────────────

export function getPreferences(opts: AuthOpts): Promise<ApiResult<UserPreferences>> {
  return apiCall("/users/me/preferences", opts);
}

/**
 * Deep-merge preference updates. You don't need to send the full object —
 * only the keys you want to change.
 *
 * Example: updatePreferences({ updates: { theme: "dark" } }, { token })
 */
export function updatePreferences(
  params: UpdatePreferencesParams,
  opts: AuthOpts
): Promise<ApiResult<UserPreferences>> {
  return apiCall("/users/me/preferences", { method: "PATCH", body: params, ...opts });
}

// ─── API Keys ─────────────────────────────────────────────────────────────────

export function listApiKeys(opts: AuthOpts): Promise<ApiResult<ApiKeysResponse>> {
  return apiCall("/users/me/api-keys", opts);
}

/**
 * Create a new API key. The `key` field in the response is shown ONCE.
 * Display it immediately and instruct the user to save it.
 */
export function createApiKey(
  params: CreateApiKeyParams,
  opts: AuthOpts
): Promise<ApiResult<CreatedApiKey>> {
  return apiCall("/users/me/api-keys", { method: "POST", body: params, ...opts });
}

export function revokeApiKey(
  keyId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/users/me/api-keys/${keyId}`, { method: "DELETE", ...opts });
}
