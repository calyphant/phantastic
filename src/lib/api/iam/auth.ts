import { isRequiresVerificationFailure } from "../errors";
import type { ApiClient } from "../client";
import type {
  ApiFailure,
  ApiResult,
  AuthChangeEmailConfirmFailureType,
  AuthChangeEmailConfirmRequest,
  AuthChangeEmailRequest,
  AuthChangeEmailRequestFailureType,
  AuthChangePasswordFailureType,
  AuthChangeEmailResponse,
  AuthChangePasswordRequest,
  AuthFailureType,
  AuthForgotPasswordFailureType,
  AuthForgotPasswordRequest,
  AuthLoginFailureType,
  AuthLoginRequest,
  AuthLogoutAllFailureType,
  AuthLogoutFailureType,
  AuthLogoutRequest,
  AuthRefreshFailureType,
  AuthRefreshRequest,
  AuthRegisterFailureType,
  AuthResendVerificationFailureType,
  AuthRegisterRequest,
  AuthRegisterResponse,
  AuthResendVerificationRequest,
  AuthResendVerificationResponse,
  AuthResetPasswordFailureType,
  AuthResetPasswordRequest,
  AuthTokens,
  AuthVerifyEmailFailureType,
  AuthVerifyEmailRequest,
  ValidationResult,
} from "../types";

const AUTH_BASE = "/auth";
const EMAIL_MAX_LENGTH = 255;
const NAME_MAX_LENGTH = 120;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const OPAQUE_TOKEN_MAX_LENGTH = 128;
const REFRESH_TOKEN_MAX_LENGTH = 4096;
const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class AuthApi {
  constructor(private readonly client: ApiClient) {}

  register(body: AuthRegisterRequest): Promise<ApiResult<AuthRegisterResponse>> {
    const validation = this.validateRegisterInput(body);
    if (!validation.valid)
      return Promise.resolve(validationFailure<AuthRegisterResponse>(validation.errors));

    return this.client.request<AuthRegisterResponse>(`${AUTH_BASE}/register`, {
      method: "POST",
      body,
      expectedStatuses: [202],
    });
  }

  verifyEmail(tokenOrBody: string | AuthVerifyEmailRequest): Promise<ApiResult<AuthTokens>> {
    const body = typeof tokenOrBody === "string" ? { token: tokenOrBody } : tokenOrBody;
    const validation = this.validateVerifyEmailInput(body);
    if (!validation.valid) return Promise.resolve(validationFailure<AuthTokens>(validation.errors));

    return this.client.request<AuthTokens>(`${AUTH_BASE}/verify-email`, {
      method: "POST",
      body,
      expectedStatuses: [201],
    });
  }

  resendVerification(
    emailOrBody: string | AuthResendVerificationRequest
  ): Promise<ApiResult<AuthResendVerificationResponse>> {
    const body = typeof emailOrBody === "string" ? { email: emailOrBody } : emailOrBody;
    const validation = this.validateResendVerificationInput(body);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<AuthResendVerificationResponse>(validation.errors));
    }

    return this.client.request<AuthResendVerificationResponse>(`${AUTH_BASE}/resend-verification`, {
      method: "POST",
      body,
      expectedStatuses: [202],
    });
  }

  login(body: AuthLoginRequest): Promise<ApiResult<AuthTokens>> {
    const validation = this.validateLoginInput(body);
    if (!validation.valid) return Promise.resolve(validationFailure<AuthTokens>(validation.errors));

    return this.client.request<AuthTokens>(`${AUTH_BASE}/login`, {
      method: "POST",
      body,
      expectedStatuses: [200],
    });
  }

  changePassword(
    body: AuthChangePasswordRequest,
    accessToken: string | null | undefined
  ): Promise<ApiResult<AuthTokens>> {
    const validation = this.validateChangePasswordInput(body);
    if (!validation.valid) return Promise.resolve(validationFailure<AuthTokens>(validation.errors));
    if (!accessToken)
      return Promise.resolve(statusFailure<AuthTokens>(401, "Authentication required."));

    return this.client.request<AuthTokens>(`${AUTH_BASE}/change-password`, {
      method: "POST",
      body,
      token: accessToken,
      expectedStatuses: [200],
    });
  }

  requestEmailChange(
    body: AuthChangeEmailRequest,
    accessToken: string | null | undefined
  ): Promise<ApiResult<AuthChangeEmailResponse>> {
    const validation = this.validateChangeEmailRequestInput(body);
    if (!validation.valid) {
      return Promise.resolve(validationFailure<AuthChangeEmailResponse>(validation.errors));
    }
    if (!accessToken) {
      return Promise.resolve(
        statusFailure<AuthChangeEmailResponse>(401, "Authentication required.")
      );
    }

    return this.client.request<AuthChangeEmailResponse>(`${AUTH_BASE}/change-email/request`, {
      method: "POST",
      body,
      token: accessToken,
      expectedStatuses: [202],
    });
  }

  confirmEmailChange(
    tokenOrBody: string | AuthChangeEmailConfirmRequest
  ): Promise<ApiResult<void>> {
    const body = typeof tokenOrBody === "string" ? { token: tokenOrBody } : tokenOrBody;
    const validation = this.validateChangeEmailConfirmInput(body);
    if (!validation.valid) return Promise.resolve(validationFailure<void>(validation.errors));

    return this.client.request<void>(`${AUTH_BASE}/change-email/confirm`, {
      method: "POST",
      body,
      expectedStatuses: [204],
    });
  }

  refresh(body: AuthRefreshRequest): Promise<ApiResult<AuthTokens>> {
    const validation = this.validateRefreshInput(body);
    if (!validation.valid) return Promise.resolve(validationFailure<AuthTokens>(validation.errors));

    return this.client.request<AuthTokens>(`${AUTH_BASE}/refresh`, {
      method: "POST",
      body,
      expectedStatuses: [200],
    });
  }

  forgotPassword(emailOrBody: string | AuthForgotPasswordRequest): Promise<ApiResult<void>> {
    const body = typeof emailOrBody === "string" ? { email: emailOrBody } : emailOrBody;
    const validation = this.validateForgotPasswordInput(body);
    if (!validation.valid) return Promise.resolve(validationFailure<void>(validation.errors));

    return this.client.request<void>(`${AUTH_BASE}/forgot-password`, {
      method: "POST",
      body,
      expectedStatuses: [204],
    });
  }

  resetPassword(body: AuthResetPasswordRequest): Promise<ApiResult<void>> {
    const validation = this.validateResetPasswordInput(body);
    if (!validation.valid) return Promise.resolve(validationFailure<void>(validation.errors));

    return this.client.request<void>(`${AUTH_BASE}/reset-password`, {
      method: "POST",
      body,
      expectedStatuses: [204],
    });
  }

  validateEmail(email: string): ValidationResult {
    return validateEmail(email);
  }

  validatePassword(password: string): ValidationResult {
    return validatePassword(password);
  }

  classifyRegisterFailure(failure: ApiFailure): AuthRegisterFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  classifyVerifyEmailFailure(failure: ApiFailure): AuthVerifyEmailFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 400) return "token_invalid_or_expired";
    if (failure.meta.status === 409) return "verification_in_progress";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  classifyResendVerificationFailure(failure: ApiFailure): AuthResendVerificationFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  classifyForgotPasswordFailure(failure: ApiFailure): AuthForgotPasswordFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  classifyResetPasswordFailure(failure: ApiFailure): AuthResetPasswordFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 400) return "token_invalid_or_expired";
    if (failure.meta.status === 404) return "user_not_found";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  classifyLoginFailure(failure: ApiFailure): AuthLoginFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 401) return "invalid_credentials";
    if (isRequiresVerificationFailure(failure)) return "requires_verification";
    if (failure.meta.status === 403 && detailLower(failure).includes("inactive"))
      return "account_inactive";
    if (failure.meta.status === 403) return "account_blocked";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  classifyChangePasswordFailure(failure: ApiFailure): AuthChangePasswordFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 400) return "password_reused";
    if (failure.meta.status === 401 && detailLower(failure).includes("current password")) {
      return "invalid_current_password";
    }
    if (failure.meta.status === 401) return "auth_invalid";
    if (failure.meta.status === 403) return "forbidden";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  classifyChangeEmailRequestFailure(failure: ApiFailure): AuthChangeEmailRequestFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 401 && detailLower(failure).includes("password")) {
      return "invalid_current_password";
    }
    if (failure.meta.status === 401) return "auth_invalid";
    if (failure.meta.status === 403) return "forbidden";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  classifyChangeEmailConfirmFailure(failure: ApiFailure): AuthChangeEmailConfirmFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 400) return "token_invalid_or_expired";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  classifyRefreshFailure(failure: ApiFailure): AuthRefreshFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 400) return "invalid_token_type";
    if (failure.meta.status === 401) return "session_invalid";
    if (failure.meta.status === 403) return "workspace_forbidden";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  logout(body: AuthLogoutRequest): Promise<ApiResult<void>> {
    const validation = validateLogoutInput(body);
    if (!validation.valid) return Promise.resolve(validationFailure<void>(validation.errors));

    return this.client.request<void>(`${AUTH_BASE}/logout`, {
      method: "POST",
      body,
      expectedStatuses: [204],
    });
  }

  classifyLogoutFailure(failure: ApiFailure): AuthLogoutFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 400) {
      const detail = detailLower(failure);
      if (detail.includes("invalid or expired")) return "invalid_or_expired_token";
      if (detail.includes("expected a refresh token")) return "invalid_token_type";
      if (detail.includes("does not belong to")) return "token_not_owned";
      if (detail.includes("not revocable")) return "token_not_revocable";
      return "unknown";
    }
    if (failure.meta.status === 401) return "invalid_or_expired_token";
    if (failure.meta.status === 403) return "share_guest";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  logoutAll(): Promise<ApiResult<void>> {
    return this.client.request<void>(`${AUTH_BASE}/logout/all`, {
      method: "POST",
      expectedStatuses: [204],
    });
  }

  classifyLogoutAllFailure(failure: ApiFailure): AuthLogoutAllFailureType {
    if (failure.meta.status === 401) return "unknown";
    if (failure.meta.status === 403) return "share_guest";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    return "unknown";
  }

  validateRegisterInput(body: AuthRegisterRequest): ValidationResult {
    return combineValidationResults(
      validateEmail(body.email),
      validatePassword(body.password),
      validateFullName(body.full_name)
    );
  }

  validateVerifyEmailInput(body: AuthVerifyEmailRequest): ValidationResult {
    return validateOpaqueToken(body.token);
  }

  validateResendVerificationInput(body: AuthResendVerificationRequest): ValidationResult {
    return validateEmail(body.email);
  }

  validateForgotPasswordInput(body: AuthForgotPasswordRequest): ValidationResult {
    return validateEmail(body.email);
  }

  validateLoginInput(body: AuthLoginRequest): ValidationResult {
    return combineValidationResults(validateEmail(body.email), validatePassword(body.password));
  }

  validateChangePasswordInput(body: AuthChangePasswordRequest): ValidationResult {
    const errors: string[] = [];
    if (
      body.old_password.length < PASSWORD_MIN_LENGTH ||
      body.old_password.length > PASSWORD_MAX_LENGTH
    ) {
      errors.push("old_password must be 8–128 characters");
    }
    if (
      body.new_password.length < PASSWORD_MIN_LENGTH ||
      body.new_password.length > PASSWORD_MAX_LENGTH
    ) {
      errors.push("new_password must be 8–128 characters");
    }
    if (body.old_password === body.new_password) {
      errors.push("new_password must be different from old_password");
    }
    return result(errors);
  }

  validateChangeEmailRequestInput(body: AuthChangeEmailRequest): ValidationResult {
    const errors: string[] = [];
    errors.push(
      ...validateEmail(body.new_email).errors.map((entry) => entry.replace("email", "new_email"))
    );
    if (
      body.current_password.length < PASSWORD_MIN_LENGTH ||
      body.current_password.length > PASSWORD_MAX_LENGTH
    ) {
      errors.push("current_password must be 8–128 characters");
    }
    return result(errors);
  }

  validateChangeEmailConfirmInput(body: AuthChangeEmailConfirmRequest): ValidationResult {
    return validateOpaqueToken(body.token);
  }

  validateResetPasswordInput(body: AuthResetPasswordRequest): ValidationResult {
    return combineValidationResults(
      validateOpaqueToken(body.token),
      validatePassword(body.new_password)
    );
  }

  validateRefreshInput(body: AuthRefreshRequest): ValidationResult {
    return combineValidationResults(
      validateRefreshToken(body.refresh_token),
      validateOptionalUuid(body.workspace_id)
    );
  }

  classifyFailure(failure: ApiFailure): AuthFailureType {
    if (failure.meta.status === 422) return "validation";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 503) return "temporarily_unavailable";
    if (isRequiresVerificationFailure(failure)) return "requires_verification";
    if (failure.meta.status === 401) {
      const detail = detailLower(failure);
      if (detail.includes("current password")) return "invalid_current_password";
      return "invalid_credentials";
    }
    if (failure.meta.status === 403) {
      if (detailLower(failure).includes("workspace")) return "workspace_forbidden";
      return "forbidden";
    }
    if (failure.meta.status === 400) return "token_invalid_or_expired";
    if (failure.meta.status === 404) return "not_found";
    return "unknown";
  }
}

function validationFailure<T>(errors: string[]): ApiResult<T> {
  return statusFailure(422, errors.join(" "));
}

function statusFailure<T>(status: number, message: string): ApiResult<T> {
  return {
    ok: false,
    error: { error: message, detail: null, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function validateEmail(email: string): ValidationResult {
  const errors: string[] = [];
  if (!email || !EMAIL_PATTERN.test(email)) errors.push("email must be valid");
  if (email.length > EMAIL_MAX_LENGTH) errors.push("email must be at most 255 characters");
  return result(errors);
}

function validatePassword(password: string): ValidationResult {
  const errors: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) errors.push("password must be at least 8 characters");
  if (password.length > PASSWORD_MAX_LENGTH) errors.push("password must be at most 128 characters");
  return result(errors);
}

function validateFullName(fullName: string | null | undefined): ValidationResult {
  const errors: string[] = [];
  if (fullName === undefined || fullName === null) {
    errors.push("full_name is required");
  } else if (typeof fullName !== "string") {
    errors.push("full_name must be a string");
  } else {
    if (fullName.length < 1) errors.push("full_name must be at least 1 character");
    if (fullName.length > NAME_MAX_LENGTH) {
      errors.push("full_name must be at most 120 characters");
    }
  }
  return result(errors);
}

function validateOpaqueToken(token: string): ValidationResult {
  const errors: string[] = [];
  if (!token) errors.push("token is required");
  if (token.length > OPAQUE_TOKEN_MAX_LENGTH) errors.push("token must be at most 128 characters");
  if (token && !OPAQUE_TOKEN_PATTERN.test(token)) errors.push("token must be URL-safe");
  return result(errors);
}

function validateRefreshToken(token: string): ValidationResult {
  const errors: string[] = [];
  if (!token) errors.push("refresh_token is required");
  if (token.length > REFRESH_TOKEN_MAX_LENGTH) {
    errors.push("refresh_token must be at most 4096 characters");
  }
  return result(errors);
}

function validateLogoutInput(body: AuthLogoutRequest): ValidationResult {
  return validateRefreshToken(body.refresh_token);
}

function validateOptionalUuid(uuid: string | null | undefined): ValidationResult {
  const errors: string[] = [];
  if (uuid && !UUID_PATTERN.test(uuid)) errors.push("workspace_id must be a valid UUID");
  return result(errors);
}

function combineValidationResults(...results: ValidationResult[]): ValidationResult {
  return result(results.flatMap((entry) => entry.errors));
}

function result(errors: string[]): ValidationResult {
  return { valid: errors.length === 0, errors };
}

function detailLower(failure: ApiFailure): string {
  return JSON.stringify(failure.error.detail ?? failure.error.error).toLowerCase();
}
