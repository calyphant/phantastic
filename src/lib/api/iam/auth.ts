import type { ApiResult, AuthTokens } from "../types";
import type { ApiClient } from "../client";

export class AuthApi {
  constructor(private client: ApiClient) {}

  register(input: {
    email: string;
    password: string;
    full_name?: string;
  }): Promise<ApiResult<{ message: string; requires_verification: boolean }>> {
    return this.client.request("/auth/register", {
      method: "POST",
      body: input,
      expectedStatuses: [202],
      successLevelByStatus: { 202: "info" },
    });
  }

  verifyEmail(token: string): Promise<ApiResult<AuthTokens>> {
    return this.client.request("/auth/verify-email", { method: "POST", body: { token } });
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

  refresh(input: { refresh_token: string; workspace_id?: string }): Promise<ApiResult<AuthTokens>> {
    return this.client.request("/auth/refresh", { method: "POST", body: input });
  }

  forgotPassword(email: string): Promise<ApiResult<void>> {
    return this.client.request("/auth/forgot-password", {
      method: "POST",
      body: { email },
      responseType: "void",
    });
  }

  resetPassword(input: { token: string; new_password: string }): Promise<ApiResult<void>> {
    return this.client.request("/auth/reset-password", {
      method: "POST",
      body: input,
      responseType: "void",
    });
  }
}
