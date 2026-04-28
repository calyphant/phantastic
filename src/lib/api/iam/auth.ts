import type { ApiFailure, ApiResult, AuthTokens } from "../types";
import type { ApiClient } from "../client";

export class AuthApi {
  constructor(private client: ApiClient) {}

  register(input: {
    email: string;
    password: string;
    full_name?: string;
    plan?: string;
  }): Promise<ApiResult<{ message: string; requires_verification: boolean }>> {
    return this.client.request("/auth/register", {
      method: "POST",
      body: input,
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  verifyEmail(token: string): Promise<ApiResult<AuthTokens>> {
    return this.client.request("/auth/verify-email", {
      method: "POST",
      body: { token },
      expectedStatuses: [201],
    });
  }

  resendVerification(email: string): Promise<ApiResult<{ message: string }>> {
    return this.client.request("/auth/resend-verification", {
      method: "POST",
      body: { email },
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  login(input: { email: string; password: string }): Promise<ApiResult<AuthTokens>> {
    return this.client.request("/auth/login", { method: "POST", body: input });
  }

  refresh(input: {
    refresh_token?: string | null;
    workspace_id?: string;
  }): Promise<ApiResult<AuthTokens>> {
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
    return this.client.request("/auth/forgot-password", {
      method: "POST",
      body: { email },
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  resetPassword(input: { token: string; new_password: string }): Promise<ApiResult<void>> {
    return this.client.request("/auth/reset-password", {
      method: "POST",
      body: input,
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  validateEmail(email: string): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!email.trim()) errors.push("email is required.");
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (email.trim() && !looksLikeEmail) errors.push("email must be a valid email address.");
    return { valid: errors.length === 0, errors };
  }

  validatePassword(password: string, minLength = 8): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!password) errors.push("password is required.");
    if (password && password.length < minLength) {
      errors.push(`password must be at least ${minLength} characters.`);
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(
    failure: ApiFailure
  ):
    | "invalid_credentials"
    | "requires_verification"
    | "inactive_account"
    | "invalid_refresh_token"
    | "token_invalid_or_expired"
    | "rate_limited"
    | "validation_error"
    | "unknown" {
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";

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
