import type { Client } from "./client";
import {
  getCurrentUserProfileApiV1UsersMeGet,
  loginApiV1AuthLoginPost,
  logoutApiV1AuthLogoutPost,
  refreshTokensApiV1AuthRefreshPost,
} from "./generated/sdk.gen";
import type { LoginRequest, TokenResponse, UserResponse } from "./generated/types.gen";

export type { LoginRequest, TokenResponse, UserResponse };

/** `POST /auth/login`: an account-scoped token pair. */
export async function login(client: Client, body: LoginRequest): Promise<TokenResponse> {
  const { data } = await loginApiV1AuthLoginPost({ client, throwOnError: true, body });
  return data;
}

/**
 * `POST /auth/refresh`. Without `workspaceId` the new access token is account-scoped; with it, the
 * token is scoped to that workspace. Whatever refresh token comes back replaces the stored one.
 */
export async function refresh(
  client: Client,
  refreshToken: string,
  workspaceId?: string
): Promise<TokenResponse> {
  const { data } = await refreshTokensApiV1AuthRefreshPost({
    client,
    throwOnError: true,
    body: { refresh_token: refreshToken, workspace_id: workspaceId ?? null },
  });
  return data;
}

/** `POST /auth/logout`: revokes the refresh token. */
export async function logout(client: Client, refreshToken: string): Promise<void> {
  await logoutApiV1AuthLogoutPost({
    client,
    throwOnError: true,
    body: { refresh_token: refreshToken },
  });
}

/** `GET /users/me`. */
export async function getMe(client: Client): Promise<UserResponse> {
  const { data } = await getCurrentUserProfileApiV1UsersMeGet({ client, throwOnError: true });
  return data;
}
