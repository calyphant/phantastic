import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  ApiKeyCreated,
  ApiKeyPreview,
  UserPreferences,
  UserProfile,
} from "../types";

export class UsersApi {
  constructor(private client: ApiClient) {}

  me(): Promise<ApiResult<UserProfile>> {
    return this.client.request("/users/me");
  }

  updateMe(
    input: Partial<Pick<UserProfile, "full_name" | "avatar_url">>
  ): Promise<ApiResult<UserProfile>> {
    return this.client.request("/users/me", { method: "PATCH", body: input });
  }

  deleteMe(): Promise<ApiResult<void>> {
    return this.client.request("/users/me", {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  getPreferences(): Promise<ApiResult<UserPreferences>> {
    return this.client.request("/users/me/preferences");
  }

  patchPreferences(updates: Partial<UserPreferences>): Promise<ApiResult<UserPreferences>> {
    return this.client.request("/users/me/preferences", { method: "PATCH", body: { updates } });
  }

  listApiKeys(): Promise<ApiResult<{ api_keys: ApiKeyPreview[] }>> {
    return this.client.request("/users/me/api-keys");
  }

  createApiKey(input: {
    name: string;
    expires_at?: string | null;
  }): Promise<ApiResult<ApiKeyCreated>> {
    return this.client.request("/users/me/api-keys", {
      method: "POST",
      body: input,
      expectedStatuses: [201],
    });
  }

  revokeApiKey(keyId: string): Promise<ApiResult<void>> {
    return this.client.request(`/users/me/api-keys/${keyId}`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  validateProfileUpdate(input: Partial<Pick<UserProfile, "full_name" | "avatar_url">>): {
    valid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];
    if (input.full_name != null && input.full_name.length > 120) {
      errors.push("full_name must be 120 characters or fewer.");
    }
    if (input.avatar_url != null && input.avatar_url !== "") {
      try {
        new URL(input.avatar_url);
      } catch {
        errors.push("avatar_url must be a valid URL when provided.");
      }
    }
    return { valid: errors.length === 0, errors };
  }

  validateApiKeyInput(input: { name: string; expires_at?: string | null }): {
    valid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];
    if (!input.name.trim()) errors.push("name is required.");
    if (input.name.length > 100) errors.push("name must be 100 characters or fewer.");
    if (input.expires_at != null) {
      const timestamp = Date.parse(input.expires_at);
      if (!Number.isFinite(timestamp)) errors.push("expires_at must be a valid ISO datetime.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "unauthenticated"
    | "not_found"
    | "validation_error"
    | "rate_limited"
    | "forbidden"
    | "unknown" {
    if (failure.meta.status === 401) return "unauthenticated";
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 403) return "forbidden";
    return "unknown";
  }
}
