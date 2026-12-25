import type { Client } from "./client";
import {
  completeMyOnboardingApiV1UsersMeOnboardingCompletePost,
  createUserApiKeyApiV1UsersMeApiKeysPost,
  deleteAccountApiV1UsersMeDelete,
  deleteCustomAvatarApiV1UsersMeAvatarDelete,
  getAvatarOptionsApiV1UsersAvatarOptionsGet,
  getMyOnboardingApiV1UsersMeOnboardingGet,
  getUserPreferencesApiV1UsersMePreferencesGet,
  listUserApiKeysApiV1UsersMeApiKeysGet,
  revokeAllUserApiKeysApiV1UsersMeApiKeysDelete,
  revokeUserApiKeyApiV1UsersMeApiKeysKeyIdDelete,
  updateUserPreferencesApiV1UsersMePreferencesPatch,
  updateUserProfileApiV1UsersMePatch,
  uploadCustomAvatarApiV1UsersMeAvatarPost,
} from "./generated/sdk.gen";
import type {
  ApiKeyCreatedResponse,
  ApiKeyItem,
  CreateApiKeyRequest,
  NotificationPreferencesResponse,
  OnboardingResponse,
  PlatformAvatarResponse,
  PreferencesResponse,
  PreferenceUpdates,
  RevokeAllApiKeysResponse,
  UpdateProfileRequest,
  UserResponse,
} from "./generated/types.gen";

export type {
  ApiKeyCreatedResponse,
  ApiKeyItem,
  CreateApiKeyRequest,
  NotificationPreferencesResponse,
  OnboardingResponse,
  PlatformAvatarResponse,
  PreferencesResponse,
  PreferenceUpdates,
  RevokeAllApiKeysResponse,
  UpdateProfileRequest,
};

/** `PATCH /users/me`: the display name, or a platform avatar by its slug. */
export async function updateMe(client: Client, body: UpdateProfileRequest): Promise<UserResponse> {
  const { data } = await updateUserProfileApiV1UsersMePatch({ client, throwOnError: true, body });
  return data;
}

/** `DELETE /users/me`. A 409 means the person is the sole active owner of a workspace. */
export async function deleteMe(client: Client): Promise<void> {
  await deleteAccountApiV1UsersMeDelete({ client, throwOnError: true });
}

/** `GET /users/me/onboarding`: the first-run steps and the next one to do. */
export async function getOnboarding(
  client: Client,
  signal?: AbortSignal
): Promise<OnboardingResponse> {
  const { data } = await getMyOnboardingApiV1UsersMeOnboardingGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

/** `POST /users/me/onboarding/complete`. A 409 `ONBOARDING_INCOMPLETE` names `next_step`. */
export async function completeOnboarding(client: Client): Promise<OnboardingResponse> {
  const { data } = await completeMyOnboardingApiV1UsersMeOnboardingCompletePost({
    client,
    throwOnError: true,
  });
  return data;
}

/** `GET /users/avatar-options`: the platform avatars a person may pick. */
export async function listAvatarOptions(
  client: Client,
  signal?: AbortSignal
): Promise<PlatformAvatarResponse[]> {
  const { data } = await getAvatarOptionsApiV1UsersAvatarOptionsGet({
    client,
    throwOnError: true,
    signal,
  });
  return data.avatars;
}

/** `POST /users/me/avatar`: a custom JPEG, PNG or WebP as multipart field `file` (5 MB, D12). */
export async function uploadAvatar(
  client: Client,
  file: Blob,
  signal?: AbortSignal
): Promise<UserResponse> {
  const { data } = await uploadCustomAvatarApiV1UsersMeAvatarPost({
    client,
    throwOnError: true,
    body: { file },
    signal,
  });
  return data;
}

/** `DELETE /users/me/avatar`: back to the platform default; answers the updated profile. */
export async function removeAvatar(client: Client): Promise<UserResponse> {
  const { data } = await deleteCustomAvatarApiV1UsersMeAvatarDelete({ client, throwOnError: true });
  return data;
}

/** `GET /users/me/preferences`. `query_limit` is read-only (D12). */
export async function getPreferences(
  client: Client,
  signal?: AbortSignal
): Promise<PreferencesResponse> {
  const { data } = await getUserPreferencesApiV1UsersMePreferencesGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

/**
 * `PATCH /users/me/preferences` with `{ updates }`. The schema requires at least one key, so an
 * empty patch is refused here rather than sent to be refused by the server.
 */
export async function updatePreferences(
  client: Client,
  updates: PreferenceUpdates
): Promise<PreferencesResponse> {
  if (Object.keys(updates).length === 0) throw new Error("updatePreferences: nothing to change");
  if (updates.notifications && Object.keys(updates.notifications).length === 0) {
    throw new Error("updatePreferences: an empty notifications patch");
  }
  const { data } = await updateUserPreferencesApiV1UsersMePreferencesPatch({
    client,
    throwOnError: true,
    body: { updates },
  });
  return data;
}

/** `GET /users/me/api-keys`: the person's active keys across workspaces, never the secret. */
export async function listMyApiKeys(client: Client, signal?: AbortSignal): Promise<ApiKeyItem[]> {
  const { data } = await listUserApiKeysApiV1UsersMeApiKeysGet({
    client,
    throwOnError: true,
    signal,
  });
  return data.api_keys;
}

/** `DELETE /users/me/api-keys/{key_id}`. */
export async function revokeApiKey(client: Client, keyId: string): Promise<void> {
  await revokeUserApiKeyApiV1UsersMeApiKeysKeyIdDelete({
    client,
    throwOnError: true,
    path: { key_id: keyId },
  });
}

/**
 * `DELETE /users/me/api-keys`: revokes every active key owned by the signed-in account user
 * across all workspaces without ending other sessions. Returns the count revoked.
 */
export async function revokeAllApiKeys(client: Client): Promise<number> {
  const { data } = await revokeAllUserApiKeysApiV1UsersMeApiKeysDelete({
    client,
    throwOnError: true,
  });
  return data.revoked;
}

/**
 * `POST /users/me/api-keys`, with the workspace's own token: the key belongs to that workspace.
 * `workspace_id` repeats it as a check the server compares against the token (users.md). `scope`
 * is a ceiling, not a grant: each use acts as the lower of the scope and the owner's live role
 * (D3). The answer's `key` is the only time the secret is returned.
 */
export async function createApiKey(
  client: Client,
  body: CreateApiKeyRequest
): Promise<ApiKeyCreatedResponse> {
  const { data } = await createUserApiKeyApiV1UsersMeApiKeysPost({
    client,
    throwOnError: true,
    body,
  });
  return data;
}
