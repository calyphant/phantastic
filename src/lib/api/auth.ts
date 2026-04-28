// src/lib/api/auth.ts
/**
 * Calyphant API — Auth & Account
 *
 * Covers:
 *  - POST /auth/register
 *  - POST /auth/login
 *  - POST /auth/refresh
 *  - POST /auth/forgot-password
 *  - POST /auth/reset-password
 *  - GET/PATCH/DELETE /api/v1/users/me
 *  - GET/PATCH /api/v1/users/me/preferences
 *  - GET/POST/DELETE /api/v1/users/me/api-keys
 */

import { get, post, patch, del } from './client.ts';

// ─── Shared token shape ───────────────────────────────────────────────────────

export interface TokenPair {
	access_token: string;
	refresh_token: string;
	token_type: 'bearer';
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export interface RegisterInput {
	email: string;
	password: string;
	full_name?: string;
}

/** Register a new account. Returns tokens immediately on success (201). */
export function register(input: RegisterInput): Promise<TokenPair> {
	return post<TokenPair>('/auth/register', input);
}

export interface LoginInput {
	email: string;
	password: string;
}

/** Authenticate with email + password (200). */
export function login(input: LoginInput): Promise<TokenPair> {
	return post<TokenPair>('/auth/login', input);
}

/** Exchange a refresh token for a fresh token pair (200). */
export function refreshTokens(refresh_token: string): Promise<TokenPair> {
	return post<TokenPair>('/auth/refresh', { refresh_token });
}

/**
 * Initiate password reset.
 * Always returns 204 regardless of whether the email is registered (anti-enumeration).
 */
export function forgotPassword(email: string): Promise<null> {
	return post<null>('/auth/forgot-password', { email });
}

export interface ResetPasswordInput {
	token: string;
	new_password: string;
}

/** Complete password reset with the single-use token from the reset email (204). */
export function resetPassword(input: ResetPasswordInput): Promise<null> {
	return post<null>('/auth/reset-password', input);
}

// ─── Current User ─────────────────────────────────────────────────────────────

export type UserTier = 'free' | 'pro' | 'team' | 'enterprise';

export interface User {
	id: string;
	email: string;
	full_name: string | null;
	avatar_url: string | null;
	tier: UserTier;
	is_verified: boolean;
	created_at: string;
}

/** Fetch the current authenticated user's profile. */
export function getMe(): Promise<User> {
	return get<User>('/api/v1/users/me');
}

export interface UpdateMeInput {
	full_name?: string;
	avatar_url?: string;
}

/** Update profile fields. Returns updated User. */
export function updateMe(input: UpdateMeInput): Promise<User> {
	return patch<User>('/api/v1/users/me', input);
}

/**
 * Soft-delete the current account and anonymise PII.
 * IRREVERSIBLE — returns 204.
 */
export function deleteMe(): Promise<null> {
	return del<null>('/api/v1/users/me');
}

// ─── Preferences ─────────────────────────────────────────────────────────────

export interface NotificationPreferences {
	email: boolean;
	in_app: boolean;
	migration_applied: boolean;
	backup_completed: boolean;
	member_joined: boolean;
}

export interface UserPreferences {
	theme: 'light' | 'dark' | 'system';
	default_schema: string;
	query_limit: number;
	auto_save_queries: boolean;
	show_row_counts: boolean;
	notifications: NotificationPreferences;
}

/** Fetch preferences, merged with server defaults. */
export function getPreferences(): Promise<UserPreferences> {
	return get<UserPreferences>('/api/v1/users/me/preferences');
}

export interface UpdatePreferencesInput {
	updates: Partial<Omit<UserPreferences, 'notifications'>> & {
		notifications?: Partial<NotificationPreferences>;
	};
}

/**
 * Deep-merge preference updates. Nested objects are merged, not replaced.
 * Returns the full merged preferences object.
 */
export function updatePreferences(input: UpdatePreferencesInput): Promise<UserPreferences> {
	return patch<UserPreferences>('/api/v1/users/me/preferences', input);
}

// ─── API Keys ─────────────────────────────────────────────────────────────────

export interface ApiKey {
	id: string;
	name: string;
	preview: string;
	last_used_at: string | null;
	expires_at: string | null;
	created_at: string;
}

export interface ApiKeyListResponse {
	api_keys: ApiKey[];
}

/** List all active API keys. Raw key values are never returned after creation. */
export function listApiKeys(): Promise<ApiKeyListResponse> {
	return get<ApiKeyListResponse>('/api/v1/users/me/api-keys');
}

export interface CreateApiKeyInput {
	name: string;
	expires_at?: string; // ISO 8601, omit for no expiry
}

export interface CreatedApiKey extends ApiKey {
	/** Raw key — returned ONCE only. Save it immediately. */
	key: string;
	warning: string;
}

/**
 * Create a new API key.
 * The `key` field in the response is shown only once — store it before discarding.
 */
export function createApiKey(input: CreateApiKeyInput): Promise<CreatedApiKey> {
	return post<CreatedApiKey>('/api/v1/users/me/api-keys', input);
}

/** Revoke an API key immediately (204). */
export function revokeApiKey(key_id: string): Promise<null> {
	return del<null>(`/api/v1/users/me/api-keys/${key_id}`);
}
