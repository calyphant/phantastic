import type { ApiClient } from "../client";
import type {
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
    return this.client.request("/users/me", { method: "DELETE", responseType: "void" });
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
    return this.client.request("/users/me/api-keys", { method: "POST", body: input });
  }

  revokeApiKey(keyId: string): Promise<ApiResult<void>> {
    return this.client.request(`/users/me/api-keys/${keyId}`, {
      method: "DELETE",
      responseType: "void",
    });
  }
}
