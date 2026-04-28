/**
 * src/lib/api/auth.ts
 *
 * All authentication endpoints.
 *
 * Rate limits (enforced server-side):
 *   POST /register   → 10 req/hour per IP (fail-closed → 503 if Redis down)
 *   POST /forgot-pw  → 8 req/hour per IP+email (fail-closed)
 *
 * Token lifecycle:
 *   access_token  → short-lived JWT, attach as Bearer on all protected routes
 *   refresh_token → longer-lived, exchange for a new pair via refresh()
 *
 * Security note: /forgot-password always returns 204 regardless of whether
 * the email exists — this prevents user enumeration. Do not infer anything
 * from a 204 response.
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type {
  TokenPair,
  LoginParams,
  RegisterParams,
  RegisterResponse,
  VerifyEmailParams,
  ResendVerificationParams,
  RefreshParams,
  ForgotPasswordParams,
  ResetPasswordParams,
} from "./types.js";

type FetchOption = Pick<RequestOptions, "fetchImpl">;

/** * Register a new user into the Redis Waiting Room. 
 * Always returns 202 Success to prevent user enumeration. 
 */
export function register(
  params: RegisterParams,
  opts: FetchOption = {}
): Promise<ApiResult<RegisterResponse>> {
  return apiCall("/auth/register", { method: "POST", body: params, ...opts });
}

/** Authenticate with email + password. Traps unverified users with 403. */
export function login(
  params: LoginParams,
  opts: FetchOption = {}
): Promise<ApiResult<TokenPair>> {
  return apiCall("/auth/login", { method: "POST", body: params, ...opts });
}

/** Verify email magic link token and receive JWTs. */
export function verifyEmail(
  params: VerifyEmailParams,
  opts: FetchOption = {}
): Promise<ApiResult<TokenPair>> {
  return apiCall("/auth/verify-email", { method: "POST", body: params, ...opts });
}

/** Resend the verification email. Max 3/hour. */
export function resendVerification(
  params: ResendVerificationParams,
  opts: FetchOption = {}
): Promise<ApiResult<undefined>> {
  return apiCall("/auth/resend-verification", { method: "POST", body: params, ...opts });
}

/**
 * Exchange a refresh token for a new token pair.
 * Pass `workspace_id` to switch workspace context at the same time.
 */
export function refresh(
  params: RefreshParams,
  opts: FetchOption = {}
): Promise<ApiResult<TokenPair>> {
  return apiCall("/auth/refresh", { method: "POST", body: params, ...opts });
}

/**
 * Initiate password reset. ALWAYS returns 204 — never reveals if email exists.
 * Returns `undefined` on success.
 */
export function forgotPassword(
  params: ForgotPasswordParams,
  opts: FetchOption = {}
): Promise<ApiResult<undefined>> {
  return apiCall("/auth/forgot-password", { method: "POST", body: params, ...opts });
}

/** Confirm password reset with the one-time token from the email link. */
export function resetPassword(
  params: ResetPasswordParams,
  opts: FetchOption = {}
): Promise<ApiResult<undefined>> {
  return apiCall("/auth/reset-password", { method: "POST", body: params, ...opts });
}
