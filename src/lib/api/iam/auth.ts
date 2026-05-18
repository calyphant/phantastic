import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  AuthFailureKind,
  AuthForgotPasswordRequest,
  AuthLoginRequest,
  AuthMessageResponse,
  AuthRefreshRequest,
  AuthRegisterRequest,
  AuthRegisterResponse,
  AuthResendVerificationRequest,
  AuthResetPasswordRequest,
  AuthTokens,
  AuthValidationResult,
  AuthVerifyEmailRequest,
} from "../types";

export type {
  AuthFailureKind,
  AuthForgotPasswordRequest,
  AuthLoginRequest,
  AuthMessageResponse,
  AuthRefreshRequest,
  AuthRegisterRequest,
  AuthRegisterResponse,
  AuthResendVerificationRequest,
  AuthResetPasswordRequest,
  AuthTokens,
  AuthValidationResult,
  AuthVerifyEmailRequest,
} from "../types";

export class AuthApi {
  constructor(private client: ApiClient) {}

  register(input: AuthRegisterRequest): Promise<ApiResult<AuthRegisterResponse>> {
    return this.client.request("/auth/register", {
      method: "POST",
      body: input,
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  verifyEmail(token: string): Promise<ApiResult<AuthTokens>> {
    const body: AuthVerifyEmailRequest = { token };
    return this.client.request("/auth/verify-email", {
      method: "POST",
      body,
      expectedStatuses: [201],
    });
  }

  resendVerification(email: string): Promise<ApiResult<AuthMessageResponse>> {
    const body: AuthResendVerificationRequest = { email };
    return this.client.request("/auth/resend-verification", {
      method: "POST",
      body,
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  login(input: AuthLoginRequest): Promise<ApiResult<AuthTokens>> {
    return this.client.request("/auth/login", { method: "POST", body: input });
  }

  refresh(input: AuthRefreshRequest): Promise<ApiResult<AuthTokens>> {
    return this.client.request("/auth/refresh", { method: "POST", body: input });
  }

  logout(): Promise<ApiResult<void>> {
    return this.client.request("/auth/logout", {
      method: "POST",
      responseType: "void",
      expectedStatuses: [200, 204],
    });
  }

  forgotPassword(email: string): Promise<ApiResult<void>> {
    const body: AuthForgotPasswordRequest = { email };
    return this.client.request("/auth/forgot-password", {
      method: "POST",
      body,
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  resetPassword(input: AuthResetPasswordRequest): Promise<ApiResult<void>> {
    return this.client.request("/auth/reset-password", {
      method: "POST",
      body: input,
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  validateEmail(email: string): AuthValidationResult {
    const errors: string[] = [];
    if (!email.trim()) errors.push("email is required.");
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (email.trim() && !looksLikeEmail) errors.push("email must be a valid email address.");
    return { valid: errors.length === 0, errors };
  }

  validatePassword(password: string, minLength = 8): AuthValidationResult {
    const errors: string[] = [];
    if (!password) errors.push("password is required.");
    if (password && password.length < minLength) {
      errors.push(`password must be at least ${minLength} characters.`);
    }
    return { valid: errors.length === 0, errors };
  }

  validateRegisterInput(input: AuthRegisterRequest): AuthValidationResult {
    const emailValidation = this.validateEmail(input.email);
    const passwordValidation = this.validatePassword(input.password);
    const errors = [...emailValidation.errors, ...passwordValidation.errors];
    if (input.full_name != null && input.full_name.length > 200) {
      errors.push("full_name must be at most 200 characters.");
    }
    if (input.plan != null && input.plan.length > 100) {
      errors.push("plan must be at most 100 characters.");
    }
    return { valid: errors.length === 0, errors };
  }

  validateResetPasswordInput(input: AuthResetPasswordRequest): AuthValidationResult {
    const errors = [...this.validatePassword(input.new_password).errors];
    if (!input.token.trim()) errors.push("token is required.");
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): AuthFailureKind {
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";

    const errorCode = failure.error.code.toUpperCase();
    if (errorCode === "REQUIRES_VERIFICATION") return "requires_verification";
    if (errorCode === "INVALID_CREDENTIALS") return "invalid_credentials";
    if (errorCode === "INACTIVE_ACCOUNT") return "inactive_account";
    if (errorCode === "INVALID_REFRESH_TOKEN") return "invalid_refresh_token";
    if (errorCode === "TOKEN_INVALID_OR_EXPIRED") return "token_invalid_or_expired";

    const message =
      `${failure.error.error} ${JSON.stringify(failure.error.detail ?? "")}`.toLowerCase();
    if (message.includes("requires_verification") || message.includes("verify your email")) {
      return "requires_verification";
    }
    if (message.includes("invalid email or password")) return "invalid_credentials";
    if (message.includes("inactive")) return "inactive_account";
    if (message.includes("refresh token")) return "invalid_refresh_token";
    if (message.includes("expired") || message.includes("invalid token")) {
      return "token_invalid_or_expired";
    }

    return "unknown";
  }
}
