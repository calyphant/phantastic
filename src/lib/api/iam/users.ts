import type { ApiClient } from "../client";
import { detailText } from "../errors";
import type {
  ApiFailure,
  ApiResult,
  UserAccountAuthFailureType,
  UserApiKeysFailureType,
  UserApiKeysResponse,
  UserAvatarDeleteFailureType,
  UserAvatarOptionsFailureType,
  UserAvatarOptionsResponse,
  UserAvatarUploadFailureType,
  UserAvatarUploadRequest,
  UserCreateApiKeyFailureType,
  UserCreateApiKeyRequest,
  UserCreateApiKeyResponse,
  UserDeleteApiKeyFailureType,
  UserDeleteMeFailureType,
  UserGetMeFailureType,
  UserPatchMeFailureType,
  UserPatchMeRequest,
  UserPatchPreferencesFailureType,
  UserPatchPreferencesRequest,
  UserPreferences,
  UserPreferencesFailureType,
  UserProfile,
  ValidationResult,
} from "../types";

const USERS_BASE = "/users";
const FULL_NAME_MAX_LENGTH = 120;
const PLATFORM_AVATAR_SLUG_MAX_LENGTH = 80;
const PLATFORM_AVATAR_SLUG_PATTERN = /^[a-z0-9-]+$/;
const AVATAR_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
const AVATAR_UPLOAD_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const PREFERENCE_THEMES = new Set(["light", "dark", "system"]);
const DEFAULT_SCHEMA_MAX_LENGTH = 63;
const PREFERENCE_UPDATE_FIELDS = new Set([
  "theme",
  "default_schema",
  "auto_save_queries",
  "show_row_counts",
  "notifications",
]);
const NOTIFICATION_PREFERENCE_FIELDS = new Set([
  "email",
  "in_app",
  "security_alerts",
  "team_activity",
  "schema_migrations",
  "backup_alerts",
  "billing_alerts",
  "platform_updates",
]);
const API_KEY_NAME_MAX_LENGTH = 120;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EXPLICIT_TIMEZONE_PATTERN = /(Z|[+-]\d{2}:\d{2})$/;

export class UsersApi {
  constructor(private readonly client: ApiClient) {}

  getMe(credential?: string | null, signal?: AbortSignal): Promise<ApiResult<UserProfile>> {
    return this.client.request<UserProfile>(`${USERS_BASE}/me`, {
      method: "GET",
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  deleteMe(
    interactiveAccessToken: string | null | undefined,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    return this.client.request<void>(`${USERS_BASE}/me`, {
      method: "DELETE",
      token: interactiveAccessToken,
      signal,
      expectedStatuses: [204],
    });
  }

  getAvatarOptions(
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<UserAvatarOptionsResponse>> {
    return this.client.request<UserAvatarOptionsResponse>(`${USERS_BASE}/avatar-options`, {
      method: "GET",
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  getPreferences(
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<UserPreferences>> {
    return this.client.request<UserPreferences>(`${USERS_BASE}/me/preferences`, {
      method: "GET",
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  patchPreferences(
    body: UserPatchPreferencesRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<UserPreferences>> {
    const requestBody = compactPatchPreferencesRequest(body);
    const validation = this.validatePatchPreferencesInput(requestBody);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<UserPreferences>(validation.errors));
    }

    return this.client.request<UserPreferences>(`${USERS_BASE}/me/preferences`, {
      method: "PATCH",
      body: requestBody,
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  getApiKeys(
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<UserApiKeysResponse>> {
    return this.client.request<UserApiKeysResponse>(`${USERS_BASE}/me/api-keys`, {
      method: "GET",
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  createApiKey(
    body: UserCreateApiKeyRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<UserCreateApiKeyResponse>> {
    const requestBody = compactCreateApiKeyRequest(body);
    const validation = this.validateCreateApiKeyInput(requestBody);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<UserCreateApiKeyResponse>(validation.errors));
    }

    return this.client.request<UserCreateApiKeyResponse>(`${USERS_BASE}/me/api-keys`, {
      method: "POST",
      body: requestBody,
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [201],
    });
  }

  deleteApiKey(
    keyId: string,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<void>> {
    const validation = this.validateApiKeyIdInput(keyId);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<void>(validation.errors));
    }

    return this.client.request<void>(`${USERS_BASE}/me/api-keys/${encodeURIComponent(keyId)}`, {
      method: "DELETE",
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [204],
    });
  }

  uploadAvatar(
    body: UserAvatarUploadRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<UserProfile>> {
    const validation = this.validateAvatarUploadInput(body);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<UserProfile>(validation.errors));
    }

    const formData = new FormData();
    formData.append("file", body.file);

    return this.client.request<UserProfile>(`${USERS_BASE}/me/avatar`, {
      method: "POST",
      body: formData,
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  deleteAvatar(credential?: string | null, signal?: AbortSignal): Promise<ApiResult<UserProfile>> {
    return this.client.request<UserProfile>(`${USERS_BASE}/me/avatar`, {
      method: "DELETE",
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  patchMe(
    body: UserPatchMeRequest,
    credential?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<UserProfile>> {
    const requestBody = compactPatchMeRequest(body);
    const validation = this.validatePatchMeInput(requestBody);
    if (!validation.valid)
      return Promise.resolve(validationFailure<UserProfile>(validation.errors));

    return this.client.request<UserProfile>(`${USERS_BASE}/me`, {
      method: "PATCH",
      body: requestBody,
      token: credential,
      auth: credential === undefined,
      signal,
      expectedStatuses: [200],
    });
  }

  classifyGetMeFailure(failure: ApiFailure): UserGetMeFailureType {
    const accountAuthFailure = classifyAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 404 && detail === "User not found.") return "user_not_found";

    return "unknown";
  }

  classifyDeleteMeFailure(failure: ApiFailure): UserDeleteMeFailureType {
    const accountAuthFailure = classifyAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (
      failure.meta.status === 403 &&
      detail === "Interactive access token required for account deletion."
    ) {
      return "interactive_access_token_required";
    }
    if (
      failure.meta.status === 503 &&
      detail === "Custom avatar cleanup failed; account deletion was not completed."
    ) {
      return "custom_avatar_cleanup_failed";
    }

    return "unknown";
  }

  classifyAvatarOptionsFailure(failure: ApiFailure): UserAvatarOptionsFailureType {
    const detail = detailText(failure.error.detail);

    if (failure.meta.status === 401 && detail === "Authorization header missing.") {
      return "auth_missing";
    }
    if (failure.meta.status === 401) return "auth_invalid";
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests cannot perform account operations."
    ) {
      return "share_guest_forbidden";
    }

    return "unknown";
  }

  classifyAvatarUploadFailure(failure: ApiFailure): UserAvatarUploadFailureType {
    const detail = detailText(failure.error.detail);

    if (failure.meta.status === 401 && detail === "Authorization header missing.") {
      return "auth_missing";
    }
    if (failure.meta.status === 401) return "auth_invalid";
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests cannot perform account operations."
    ) {
      return "share_guest_forbidden";
    }
    if (failure.meta.status === 404 && detail === "User not found.") return "user_not_found";
    if (failure.meta.status === 413) return "file_too_large";
    if (failure.meta.status === 415) return "unsupported_media_type";
    if (failure.meta.status === 422 && detail === null) return "validation";
    if (failure.meta.status === 422) return "invalid_image";
    if (failure.meta.status === 503) return "avatar_service_unavailable";

    return "unknown";
  }

  classifyAvatarDeleteFailure(failure: ApiFailure): UserAvatarDeleteFailureType {
    const detail = detailText(failure.error.detail);

    if (failure.meta.status === 401 && detail === "Authorization header missing.") {
      return "auth_missing";
    }
    if (failure.meta.status === 401) return "auth_invalid";
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests cannot perform account operations."
    ) {
      return "share_guest_forbidden";
    }
    if (failure.meta.status === 404 && detail === "User not found.") return "user_not_found";
    if (failure.meta.status === 503) return "custom_avatar_cleanup_failed";

    return "unknown";
  }

  classifyPreferencesFailure(failure: ApiFailure): UserPreferencesFailureType {
    const detail = detailText(failure.error.detail);

    if (failure.meta.status === 401 && detail === "Authorization header missing.") {
      return "auth_missing";
    }
    if (failure.meta.status === 401) return "auth_invalid";
    if (
      failure.meta.status === 403 &&
      detail === "Share-link guests cannot perform account operations."
    ) {
      return "share_guest_forbidden";
    }
    if (failure.meta.status === 404 && detail === "User not found.") return "user_not_found";

    return "unknown";
  }

  classifyPatchPreferencesFailure(failure: ApiFailure): UserPatchPreferencesFailureType {
    const preferenceFailure = this.classifyPreferencesFailure(failure);
    if (preferenceFailure !== "unknown") return preferenceFailure;
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyApiKeysFailure(failure: ApiFailure): UserApiKeysFailureType {
    const accountAuthFailure = classifyAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    return "unknown";
  }

  classifyCreateApiKeyFailure(failure: ApiFailure): UserCreateApiKeyFailureType {
    const accountAuthFailure = classifyAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 400 && detail === "Workspace context is required.") {
      return "workspace_context_required";
    }
    if (
      failure.meta.status === 403 &&
      detail === "API key scope cannot differ from the authenticated workspace."
    ) {
      return "workspace_scope_mismatch";
    }
    if (failure.meta.status === 403 && detail === "Not a member of the requested workspace.") {
      return "workspace_membership_missing";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyDeleteApiKeyFailure(failure: ApiFailure): UserDeleteApiKeyFailureType {
    const accountAuthFailure = classifyAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 404 && detail === "API key not found.") {
      return "api_key_not_found";
    }
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  classifyPatchMeFailure(failure: ApiFailure): UserPatchMeFailureType {
    const accountAuthFailure = classifyAccountAuthFailure(failure);
    if (accountAuthFailure) return accountAuthFailure;

    const detail = detailText(failure.error.detail);
    if (failure.meta.status === 404 && detail === "User not found.") return "user_not_found";
    if (failure.meta.status === 422) return "validation";

    return "unknown";
  }

  validatePatchMeInput(body: UserPatchMeRequest): ValidationResult {
    return validatePatchMeInput(body);
  }

  validateAvatarUploadInput(body: UserAvatarUploadRequest): ValidationResult {
    return validateAvatarUploadInput(body);
  }

  validatePatchPreferencesInput(body: UserPatchPreferencesRequest): ValidationResult {
    return validatePatchPreferencesInput(body);
  }

  validateCreateApiKeyInput(body: UserCreateApiKeyRequest): ValidationResult {
    return validateCreateApiKeyInput(body);
  }

  validateApiKeyIdInput(keyId: string): ValidationResult {
    return validateApiKeyIdInput(keyId);
  }
}

function classifyAccountAuthFailure(failure: ApiFailure): UserAccountAuthFailureType | null {
  const detail = detailText(failure.error.detail);

  if (failure.meta.status === 401 && detail === "Authorization header missing.") {
    return "auth_missing";
  }
  if (failure.meta.status === 401 && detail === "Token has expired.") return "token_expired";
  if (failure.meta.status === 401 && detail === "Invalid token.") return "invalid_token";
  if (failure.meta.status === 401 && detail === "Invalid token type. Use an access token.") {
    return "invalid_token_type";
  }
  if (failure.meta.status === 401 && detail === "User is no longer active.") {
    return "account_inactive";
  }
  if (
    failure.meta.status === 401 &&
    detail === "User, workspace, or membership is no longer active."
  ) {
    return "workspace_membership_inactive";
  }
  if (failure.meta.status === 401 && detail === "Token has been revoked.") {
    return "token_revoked";
  }
  if (failure.meta.status === 401 && detail === "Workspace is no longer active.") {
    return "workspace_inactive";
  }
  if (failure.meta.status === 401 && detail === "Workspace token has been revoked.") {
    return "workspace_token_revoked";
  }
  if (failure.meta.status === 401 && detail === "Invalid or expired share guest session.") {
    return "share_guest_session_invalid";
  }
  if (failure.meta.status === 401 && detail === "Invalid or expired API key.") {
    return "api_key_invalid_or_expired";
  }
  if (
    failure.meta.status === 403 &&
    detail === "Account is not verified. API access is suspended."
  ) {
    return "api_access_suspended";
  }
  if (
    failure.meta.status === 403 &&
    detail === "Share-link guests cannot perform account operations."
  ) {
    return "share_guest_forbidden";
  }
  if (failure.meta.status === 500 && detail === "Database not ready.") {
    return "api_key_database_not_ready";
  }
  if (failure.meta.status === 503 && detail === "Database not ready.") {
    return "auth_database_not_ready";
  }

  return null;
}

function compactPatchMeRequest(body: UserPatchMeRequest): UserPatchMeRequest {
  return Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined)
  ) as UserPatchMeRequest;
}

function validateApiKeyIdInput(keyId: string): ValidationResult {
  const errors: string[] = [];

  if (typeof keyId !== "string") {
    errors.push("key_id must be a UUID string");
  } else if (!UUID_PATTERN.test(keyId)) {
    errors.push("key_id must be a valid UUID");
  }

  return { valid: errors.length === 0, errors };
}

function compactCreateApiKeyRequest(body: UserCreateApiKeyRequest): UserCreateApiKeyRequest {
  if (!isPlainRecord(body)) return {} as UserCreateApiKeyRequest;

  return Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined)
  ) as unknown as UserCreateApiKeyRequest;
}

function validateCreateApiKeyInput(body: UserCreateApiKeyRequest): ValidationResult {
  const errors: string[] = [];
  const supportedFields = new Set(["name", "expires_at", "workspace_id"]);
  const requestBody = body as unknown as Record<string, unknown>;

  for (const field of Object.keys(requestBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }

  if (!Object.prototype.hasOwnProperty.call(requestBody, "name")) {
    errors.push("name is required");
  } else if (requestBody.name === null) {
    errors.push("name cannot be null");
  } else if (typeof requestBody.name !== "string") {
    errors.push("name must be a string");
  } else {
    if (requestBody.name.length < 1) errors.push("name must be at least 1 character");
    if (requestBody.name.length > API_KEY_NAME_MAX_LENGTH) {
      errors.push("name must be at most 120 characters");
    }
  }

  if (Object.prototype.hasOwnProperty.call(requestBody, "expires_at")) {
    const expiresAt = requestBody.expires_at;
    if (expiresAt !== null) {
      if (typeof expiresAt !== "string") {
        errors.push("expires_at must be an ISO 8601 datetime string or null");
      } else {
        const timestamp = Date.parse(expiresAt);
        if (Number.isNaN(timestamp)) errors.push("expires_at must be a valid ISO 8601 datetime");
        if (!EXPLICIT_TIMEZONE_PATTERN.test(expiresAt)) {
          errors.push("expires_at must include an explicit timezone offset");
        }
        if (!Number.isNaN(timestamp) && timestamp <= Date.now()) {
          errors.push("expires_at must be in the future");
        }
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(requestBody, "workspace_id")) {
    const workspaceId = requestBody.workspace_id;
    if (workspaceId === null) {
      errors.push("workspace_id cannot be null");
    } else if (typeof workspaceId !== "string") {
      errors.push("workspace_id must be a UUID string");
    } else if (!UUID_PATTERN.test(workspaceId)) {
      errors.push("workspace_id must be a valid UUID");
    }
  }

  return { valid: errors.length === 0, errors };
}

function compactPatchPreferencesRequest(
  body: UserPatchPreferencesRequest
): UserPatchPreferencesRequest {
  const requestBody = isPlainRecord(body)
    ? Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined))
    : {};

  if (isPlainRecord(requestBody.updates)) {
    const updates = Object.fromEntries(
      Object.entries(requestBody.updates).filter(([, value]) => value !== undefined)
    );

    if (isPlainRecord(updates.notifications)) {
      updates.notifications = Object.fromEntries(
        Object.entries(updates.notifications).filter(([, value]) => value !== undefined)
      );
    }

    requestBody.updates = updates;
  }

  return requestBody as unknown as UserPatchPreferencesRequest;
}

function validatePatchPreferencesInput(body: UserPatchPreferencesRequest): ValidationResult {
  const errors: string[] = [];
  const requestBody = body as unknown as Record<string, unknown>;
  const updates = requestBody.updates;

  for (const field of Object.keys(requestBody)) {
    if (field !== "updates") errors.push(`${field} is not supported`);
  }

  if (!isPlainRecord(updates)) {
    errors.push("updates is required");
    return { valid: false, errors };
  }

  const updateKeys = Object.keys(updates);
  for (const field of updateKeys) {
    if (!PREFERENCE_UPDATE_FIELDS.has(field)) errors.push(`updates.${field} is not supported`);
  }

  const supportedUpdateKeys = updateKeys.filter((field) => PREFERENCE_UPDATE_FIELDS.has(field));
  if (supportedUpdateKeys.length === 0) {
    errors.push("updates must contain at least one preference field");
  }

  validatePreferenceScalar(updates, "theme", errors, (value) => {
    if (typeof value !== "string" || !PREFERENCE_THEMES.has(value)) {
      errors.push("updates.theme must be light, dark, or system");
    }
  });
  validatePreferenceScalar(updates, "default_schema", errors, (value) => {
    if (typeof value !== "string") {
      errors.push("updates.default_schema must be a string");
      return;
    }
    if (value.length < 1) errors.push("updates.default_schema must be at least 1 character");
    if (value.length > DEFAULT_SCHEMA_MAX_LENGTH) {
      errors.push("updates.default_schema must be at most 63 characters");
    }
  });
  validateBooleanPreference(updates, "auto_save_queries", errors);
  validateBooleanPreference(updates, "show_row_counts", errors);

  if (Object.prototype.hasOwnProperty.call(updates, "notifications")) {
    const notifications = updates.notifications;
    if (notifications === null) {
      errors.push("updates.notifications cannot be null");
    } else if (!isPlainRecord(notifications)) {
      errors.push("updates.notifications must be an object");
    } else {
      const notificationKeys = Object.keys(notifications);
      for (const field of notificationKeys) {
        if (!NOTIFICATION_PREFERENCE_FIELDS.has(field)) {
          errors.push(`updates.notifications.${field} is not supported`);
        }
      }

      const supportedNotificationKeys = notificationKeys.filter((field) =>
        NOTIFICATION_PREFERENCE_FIELDS.has(field)
      );
      if (supportedNotificationKeys.length === 0) {
        errors.push("updates.notifications must contain at least one notification field");
      }

      for (const field of supportedNotificationKeys) {
        validateBooleanPreference(notifications, field, errors, `updates.notifications.${field}`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

function validatePreferenceScalar(
  updates: Record<string, unknown>,
  field: string,
  errors: string[],
  validate: (value: unknown) => void
): void {
  if (!Object.prototype.hasOwnProperty.call(updates, field)) return;
  const value = updates[field];
  if (value === null) {
    errors.push(`updates.${field} cannot be null`);
    return;
  }
  validate(value);
}

function validateBooleanPreference(
  updates: Record<string, unknown>,
  field: string,
  errors: string[],
  path = `updates.${field}`
): void {
  validatePreferenceScalar(updates, field, errors, (value) => {
    if (typeof value !== "boolean") errors.push(`${path} must be a boolean`);
  });
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validatePatchMeInput(body: UserPatchMeRequest): ValidationResult {
  const errors: string[] = [];
  const supportedFields = new Set(["full_name", "platform_avatar_slug"]);
  const recordBody = body as Record<string, unknown>;
  const candidate = body as { full_name?: string | null; platform_avatar_slug?: string | null };
  const hasFullName = Object.prototype.hasOwnProperty.call(recordBody, "full_name");
  const hasPlatformAvatarSlug = Object.prototype.hasOwnProperty.call(
    recordBody,
    "platform_avatar_slug"
  );

  for (const field of Object.keys(recordBody)) {
    if (!supportedFields.has(field)) errors.push(`${field} is not supported`);
  }
  if (!hasFullName && !hasPlatformAvatarSlug) {
    errors.push("at least one profile field is required");
  }

  if (hasFullName) {
    const fullName = candidate.full_name;
    if (fullName === null) {
      errors.push("full_name cannot be null");
    } else if (typeof fullName !== "string") {
      errors.push("full_name must be a string");
    } else {
      if (fullName.length < 1) errors.push("full_name must be at least 1 character");
      if (fullName.length > FULL_NAME_MAX_LENGTH) {
        errors.push("full_name must be at most 120 characters");
      }
    }
  }

  if (hasPlatformAvatarSlug) {
    const platformAvatarSlug = candidate.platform_avatar_slug;
    if (platformAvatarSlug === null) {
      errors.push("platform_avatar_slug cannot be null");
    } else if (typeof platformAvatarSlug !== "string") {
      errors.push("platform_avatar_slug must be a string");
    } else {
      if (platformAvatarSlug.length < 1) {
        errors.push("platform_avatar_slug must be at least 1 character");
      }
      if (platformAvatarSlug.length > PLATFORM_AVATAR_SLUG_MAX_LENGTH) {
        errors.push("platform_avatar_slug must be at most 80 characters");
      }
      if (platformAvatarSlug && !PLATFORM_AVATAR_SLUG_PATTERN.test(platformAvatarSlug)) {
        errors.push("platform_avatar_slug must use lowercase letters, digits, and hyphens");
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

function validateAvatarUploadInput(body: UserAvatarUploadRequest): ValidationResult {
  const errors: string[] = [];
  const file = body.file;

  if (typeof File === "undefined" || !(file instanceof File)) {
    errors.push("file is required");
    return { valid: false, errors };
  }
  if (file.size === 0) errors.push("file cannot be empty");
  if (file.size > AVATAR_UPLOAD_MAX_BYTES) errors.push("file must be at most 5MB");
  if (!AVATAR_UPLOAD_CONTENT_TYPES.has(file.type)) {
    errors.push("file must be a JPEG, PNG, or WebP image");
  }

  return { valid: errors.length === 0, errors };
}

function validationFailure<T>(errors: string[]): ApiResult<T> {
  return {
    ok: false,
    error: { error: errors.join(" "), detail: null, status: 422 },
    meta: { status: 422, headers: new Headers(), contentType: "application/json" },
  };
}
