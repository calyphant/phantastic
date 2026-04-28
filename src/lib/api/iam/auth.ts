/**
 * @module auth
 *
 * API client for /api/v1/auth — the Calyphant authentication domain.
 *
 * Architecture notes:
 * - Registration uses a Redis Waiting Room: no DB record exists until /verify-email succeeds.
 * - /verify-email is the sole event that creates the user, creates their workspace, and issues tokens.
 * - Login distinguishes three 403 sub-states; callers MUST check `requiresVerification` before
 *   rendering any error message.
 * - Every successful auth event issues BOTH an access token (60 min) AND a refresh token (30 days).
 *   Always replace both. Never store either in localStorage.
 * - /refresh rotates the refresh token. The old refresh token is immediately dead after a successful call.
 * - Logout is client-side only — no server revocation endpoint exists.
 */

// ─── Base ────────────────────────────────────────────────────────────────────

const BASE = "/api/v1/auth";

// ─── Shared shapes ───────────────────────────────────────────────────────────

/**
 * Every non-2xx response body from the auth domain.
 *
 * `detail` is:
 *   - `null`        → generic error, read `error` for a human message
 *   - `object`      → structured sub-state (e.g. `{ requires_verification: true }`)
 *   - `FieldError[]`→ 422 validation failures, one entry per invalid field
 */
export interface ApiError {
  error: string;
  code:
    | "HTTP_ERROR"
    | "VALIDATION_ERROR"
    | "UNAUTHENTICATED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "RATE_LIMITED"
    | "INTERNAL_ERROR";
  detail: VerificationRequiredDetail | FieldError[] | null;
  request_id: string;
}

/** Attached to `detail` on 403 responses when the account is awaiting email verification. */
export interface VerificationRequiredDetail {
  message: string;
  requires_verification: true;
}

/** One entry in `detail` on 422 responses. */
export interface FieldError {
  field: string;   // e.g. "body → password"
  message: string; // e.g. "String should have at least 8 characters"
  type: string;    // e.g. "string_too_short"
}

/** The token pair returned by /login, /verify-email, and /refresh. */
export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
}

/** Wraps every API response so callers always get both data and the request ID. */
export type AuthResult<T> =
  | { ok: true; data: T; requestId: string }
  | { ok: false; error: ApiError; requestId: string };

// ─── Internal fetch helper ───────────────────────────────────────────────────

async function authFetch<T>(
  path: string,
  body: unknown
): Promise<AuthResult<T>> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const requestId =
    res.headers.get("X-Request-ID") ?? "unknown";

  // 204 No Content — success with no body
  if (res.status === 204) {
    return { ok: true, data: null as T, requestId };
  }

  const json = await res.json();

  if (res.ok) {
    return { ok: true, data: json as T, requestId };
  }

  return { ok: false, error: json as ApiError, requestId };
}

// ─── Type guards ─────────────────────────────────────────────────────────────

/**
 * Returns true when a failed auth/login 403 means the account exists but
 * the email is unverified (either Redis-pending or legacy DB unverified).
 *
 * When this is true, callers MUST NOT show a generic credential error. They
 * must show an email-verification prompt with a resend CTA.
 */
export function isVerificationRequired(
  error: ApiError
): error is ApiError & { detail: VerificationRequiredDetail } {
  return (
    typeof error.detail === "object" &&
    error.detail !== null &&
    !Array.isArray(error.detail) &&
    (error.detail as VerificationRequiredDetail).requires_verification === true
  );
}

/** Returns true when `detail` is a validation error array (422). */
export function isValidationError(
  error: ApiError
): error is ApiError & { detail: FieldError[] } {
  return Array.isArray(error.detail);
}

// ─── Endpoints ───────────────────────────────────────────────────────────────

// ── POST /auth/register ──────────────────────────────────────────────────────

export interface RegisterRequest {
  email: string;
  password: string;   // 8–128 chars
  full_name?: string; // optional display name
}

/**
 * Stores a pending registration in Redis and sends a verification email.
 * Does NOT create a DB user. Always returns 202 — even if the email is
 * already taken (intentional: prevents account enumeration).
 *
 * On success: navigate to /check-inbox. Do NOT redirect to the dashboard.
 *
 * Rate limit: 10 requests / IP / hour.
 * On 429 or 503: surface "Registration temporarily unavailable."
 */
export interface RegisterResponse {
  message: string;
  requires_verification: true;
}

export async function register(
  body: RegisterRequest
): Promise<AuthResult<RegisterResponse>> {
  return authFetch<RegisterResponse>("/register", body);
}

// ── POST /auth/verify-email ──────────────────────────────────────────────────

export interface VerifyEmailRequest {
  /** Token extracted from the ?token= query param in the verification URL. */
  token: string;
}

/**
 * Consumes the Redis pending record, creates the DB user AND their initial
 * workspace, and issues the first token pair.
 *
 * On 201: store both tokens, redirect to /onboarding. No intermediate screen.
 * On 400: link expired or already verified — show resend CTA.
 *
 * The JWT's `workspace_id` claim is already populated after this call.
 * No extra workspace fetch is needed before redirecting.
 */
export async function verifyEmail(
  body: VerifyEmailRequest
): Promise<AuthResult<TokenPair>> {
  return authFetch<TokenPair>("/verify-email", body);
}

// ── POST /auth/resend-verification ──────────────────────────────────────────

export interface ResendVerificationRequest {
  email: string;
}

/**
 * Resends the verification email using the existing Redis token.
 * Always returns 202 regardless of whether the email is in a pending state
 * (intentional: prevents enumeration).
 *
 * UI: disable the resend button for 60 seconds after each 202.
 * On 503: "Email sending is temporarily unavailable."
 *
 * Rate limit: 3 requests / IP+email / hour.
 */
export interface ResendVerificationResponse {
  message: string;
}

export async function resendVerification(
  body: ResendVerificationRequest
): Promise<AuthResult<ResendVerificationResponse>> {
  return authFetch<ResendVerificationResponse>("/resend-verification", body);
}

// ── POST /auth/login ─────────────────────────────────────────────────────────

export interface LoginRequest {
  email: string;
  password: string;
}

/**
 * Authenticates with email + password. Returns a token pair on 200.
 *
 * Three distinct error states — callers MUST branch on all three:
 *
 *   401 → Wrong credentials.
 *         Show generic "Invalid email or password." Never name which field.
 *
 *   403 + isVerificationRequired(error) → Email not verified.
 *         Show "Please verify your email" + resend CTA.
 *         Do NOT show a credential error.
 *
 *   403 + !isVerificationRequired(error) → Account inactive/banned.
 *         Show "Your account has been deactivated. Contact support."
 *
 * Do NOT auto-redirect or pre-fill fields after a failed login attempt.
 */
export async function login(
  body: LoginRequest
): Promise<AuthResult<TokenPair>> {
  return authFetch<TokenPair>("/login", body);
}

// ── POST /auth/refresh ───────────────────────────────────────────────────────

export interface RefreshRequest {
  refresh_token: string;
  /**
   * Optional. If provided and the user is a member of this workspace, the
   * new access token will be scoped to it. Falls back to the user's primary
   * workspace if omitted or if membership check fails.
   *
   * Must be provided after: accepting an invite, creating a workspace,
   * leaving a workspace, or switching workspace context.
   */
  workspace_id?: string;
}

/**
 * Exchanges a refresh token for a new token pair. The old refresh token is
 * immediately invalid after a successful call — store both new tokens at once.
 *
 * Caller responsibilities:
 * - Proactive refresh: call this when the access token is within 5 minutes of
 *   expiry (decode `exp` claim client-side, do NOT wait for a 401).
 * - Reactive refresh: on any 401 from a protected endpoint, call this once,
 *   then retry the original request. On a second 401, force logout.
 * - Concurrency: never allow more than one in-flight refresh at a time.
 *   Queue other failing requests and replay them after the new token arrives.
 * - Multi-tab: use BroadcastChannel to share the new token pair with other
 *   open tabs so they don't each trigger their own refresh.
 *
 * On 401 from THIS endpoint: session fully expired. Clear tokens → /login.
 */
export async function refresh(
  body: RefreshRequest
): Promise<AuthResult<TokenPair>> {
  return authFetch<TokenPair>("/refresh", body);
}

// ── POST /auth/forgot-password ───────────────────────────────────────────────

export interface ForgotPasswordRequest {
  email: string;
}

/**
 * Initiates password reset. Stores a one-time token in Redis (1-hour TTL)
 * and sends a reset email.
 *
 * Always returns 204 — even if the email is not registered (prevents enumeration).
 * On 204: show "If an account exists with that email, a reset link has been sent."
 * Disable the submit button for 60 seconds after any successful submission.
 *
 * Rate limit: 8 requests / IP+email / hour.
 */
export async function forgotPassword(
  body: ForgotPasswordRequest
): Promise<AuthResult<null>> {
  return authFetch<null>("/forgot-password", body);
}

// ── POST /auth/reset-password ────────────────────────────────────────────────

export interface ResetPasswordRequest {
  /** Extracted from the ?token= query param in the reset email URL. */
  token: string;
  new_password: string; // 8–128 chars
}

/**
 * Completes the password reset. The token is consumed on use and cannot
 * be replayed — calling this twice with the same token will return 400.
 *
 * On 204: show success, redirect to /login after 2–3 seconds.
 *         Do NOT auto-login the user.
 * On 400: "This link has expired or has already been used." + /forgot-password link.
 * On 404: user was deleted between token issuance and this call — show generic error.
 *
 * Strip the token from the URL after this call to prevent bookmarking a dead link.
 */
export async function resetPassword(
  body: ResetPasswordRequest
): Promise<AuthResult<null>> {
  return authFetch<null>("/reset-password", body);
}