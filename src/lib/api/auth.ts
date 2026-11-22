import type { Client } from "./client";
import {
  confirmEmailChangeApiV1AuthChangeEmailConfirmPost,
  forgotPasswordApiV1AuthForgotPasswordPost,
  getCurrentUserProfileApiV1UsersMeGet,
  loginApiV1AuthLoginPost,
  logoutApiV1AuthLogoutPost,
  refreshTokensApiV1AuthRefreshPost,
  registerApiV1AuthRegisterPost,
  resendVerificationApiV1AuthResendVerificationPost,
  resetPasswordApiV1AuthResetPasswordPost,
  verifyEmailApiV1AuthVerifyEmailPost,
} from "./generated/sdk.gen";
import type {
  LoginRequest,
  RegisterRequest,
  TokenResponse,
  UserResponse,
} from "./generated/types.gen";

export type { LoginRequest, RegisterRequest, TokenResponse, UserResponse };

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

/** `POST /auth/register`: always accepted with the same body, whatever the account state. */
export async function register(client: Client, body: RegisterRequest): Promise<void> {
  await registerApiV1AuthRegisterPost({ client, throwOnError: true, body });
}

/** `POST /auth/verify-email` (201): a token pair scoped to the new default workspace. */
export async function verifyEmail(client: Client, token: string): Promise<TokenResponse> {
  const { data } = await verifyEmailApiV1AuthVerifyEmailPost({
    client,
    throwOnError: true,
    body: { token },
  });
  return data;
}

/** `POST /auth/resend-verification`: the same 202 for every address. */
export async function resendVerification(client: Client, email: string): Promise<void> {
  await resendVerificationApiV1AuthResendVerificationPost({
    client,
    throwOnError: true,
    body: { email },
  });
}

/** `POST /auth/forgot-password`: 204 for every address. */
export async function forgotPassword(client: Client, email: string): Promise<void> {
  await forgotPasswordApiV1AuthForgotPasswordPost({ client, throwOnError: true, body: { email } });
}

/** `POST /auth/reset-password`: consumes the emailed token; the answer carries no tokens. */
export async function resetPassword(
  client: Client,
  token: string,
  newPassword: string
): Promise<void> {
  await resetPasswordApiV1AuthResetPasswordPost({
    client,
    throwOnError: true,
    body: { token, new_password: newPassword },
  });
}

/** `POST /auth/change-email/confirm`: consumes the token sent to the new address. */
export async function confirmEmailChange(client: Client, token: string): Promise<void> {
  await confirmEmailChangeApiV1AuthChangeEmailConfirmPost({
    client,
    throwOnError: true,
    body: { token },
  });
}
