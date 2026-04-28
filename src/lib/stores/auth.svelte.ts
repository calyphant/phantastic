// src/lib/stores/auth.svelte.ts
/**
 * Auth Store
 *
 * Manages the user session lifecycle:
 * - Stores access + refresh tokens in memory (access) and localStorage (refresh)
 * - Handles automatic token refresh on 401 with a single in-flight refresh promise
 * - Exposes the current user profile
 * - Provides login / logout helpers that update the API client token
 *
 * Usage:
 *   import { auth } from '$lib/stores/auth.svelte';
 *   auth.user          // User | null
 *   auth.isLoggedIn    // boolean
 *   auth.isLoading     // boolean (initial session restore)
 *   await auth.login({ email, password })
 *   auth.logout()
 */

import { setAccessToken } from '$lib/api/client';
import { login as apiLogin, refreshTokens, getMe } from '$lib/api/auth';
import { workspace } from '$lib/stores/workspace.svelte';
import type { LoginInput, User, TokenPair } from '$lib/api/auth';

const REFRESH_TOKEN_KEY = 'calyph:refresh_token';
const ACCESS_TOKEN_KEY  = 'calyph:access_token'; // short-lived; stored for page reload

// How many ms before token expiry to proactively refresh.
// JWTs from Calyphant expire in 15 min; refresh at 13 min.
const REFRESH_BUFFER_MS = 2 * 60 * 1000;

function createAuthStore() {
	let user        = $state<User | null>(null);
	let isLoading   = $state(true);   // true until initial session restore completes
	let isRefreshing = $state(false);

	// Single in-flight refresh promise to prevent race conditions
	let refreshPromise: Promise<TokenPair | null> | null = null;
	let refreshPromiseTarget: string | null | undefined = undefined;
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;

	// ── Internal helpers ───────────────────────────────────────────────────

	function saveTokens(pair: TokenPair) {
		setAccessToken(pair.access_token);
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(REFRESH_TOKEN_KEY, pair.refresh_token);
			// Also cache access token so a hard reload doesn't flash the login page
			// while refresh is in flight
			localStorage.setItem(ACCESS_TOKEN_KEY, pair.access_token);
		}
		scheduleRefresh(pair.access_token);
	}

	function clearTokens() {
		setAccessToken(null);
		if (typeof localStorage !== 'undefined') {
			localStorage.removeItem(REFRESH_TOKEN_KEY);
			localStorage.removeItem(ACCESS_TOKEN_KEY);
		}
		if (refreshTimer !== null) {
			clearTimeout(refreshTimer);
			refreshTimer = null;
		}
	}

	/** Decode JWT expiry without a library (exp claim is public). */
	function getTokenExpiry(token: string): number | null {
		try {
			const payload = JSON.parse(atob(token.split('.')[1]));
			return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
		} catch {
			return null;
		}
	}

	function scheduleRefresh(accessToken: string) {
		if (refreshTimer !== null) clearTimeout(refreshTimer);

		const expiry = getTokenExpiry(accessToken);
		if (!expiry) return;

		const delay = expiry - Date.now() - REFRESH_BUFFER_MS;
		if (delay <= 0) {
			// Token is already close to expiry; refresh immediately
			void doRefresh();
			return;
		}

		refreshTimer = setTimeout(() => {
			void doRefresh();
		}, delay);
	}

	async function doRefresh(targetWorkspaceId?: string): Promise<TokenPair | null> {
		// Determine the actual workspace ID we want to refresh for
		const workspaceId = targetWorkspaceId || workspace.active?.id || (
			typeof localStorage !== 'undefined' ? localStorage.getItem('calyph:workspace_id') : null
		);

		// Deduplicate concurrent refresh calls IF they target the same workspace
		if (refreshPromise && refreshPromiseTarget === workspaceId) {
			return refreshPromise;
		}

		const storedRefresh = typeof localStorage !== 'undefined'
			? localStorage.getItem(REFRESH_TOKEN_KEY)
			: null;

		if (!storedRefresh) {
			clearTokens();
			user = null;
			return null;
		}

		isRefreshing = true;
		refreshPromiseTarget = workspaceId;

		refreshPromise = refreshTokens(storedRefresh, workspaceId || undefined)
			.then((pair) => {
				saveTokens(pair);
				return pair;
			})
			.catch(() => {
				// Refresh failed (expired or revoked) — force logout
				clearTokens();
				user = null;
				return null;
			})
			.finally(() => {
				isRefreshing = false;
				refreshPromise = null;
				refreshPromiseTarget = undefined;
			});

		return refreshPromise;
	}

	// ── Public API ─────────────────────────────────────────────────────────

	/**
	 * Restore session on app boot.
	 * Call once inside (app)/+layout.svelte's onMount.
	 */
	async function restore() {
		isLoading = true;
		try {
			// Try cached access token first for speed
			const cachedAccess = typeof localStorage !== 'undefined'
				? localStorage.getItem(ACCESS_TOKEN_KEY)
				: null;

			if (cachedAccess) {
				const expiry = getTokenExpiry(cachedAccess);
				const isValid = expiry ? expiry - Date.now() > 30_000 : false;

				if (isValid) {
					setAccessToken(cachedAccess);
					scheduleRefresh(cachedAccess);
					user = await getMe();
					return;
				}
			}

			// Cached token missing or expired → try refresh
			const pair = await doRefresh();
			if (pair) {
				user = await getMe();
			}
		} catch {
			// getMe failed after a valid token — edge case, clear session
			clearTokens();
			user = null;
		} finally {
			isLoading = false;
		}
	}

	async function login(input: LoginInput): Promise<void> {
		const pair = await apiLogin(input);
		saveTokens(pair);
		user = await getMe();
	}

	function logout() {
		clearTokens();
		user = null;
		// Redirect handled by the calling component
	}

	/** Called by the API client interceptor on 401 to attempt a single refresh. */
	async function handleUnauthorized(): Promise<string | null> {
		const pair = await doRefresh();
		return pair ? pair.access_token : null;
	}

	async function switchWorkspace(workspaceId: string) {
		// Force a refresh for the target workspace.
		// This ensures we have a token with the correct workspace_id encoded.
		await doRefresh(workspaceId);

		// Re-fetch profile to ensure auth.user and components react to the new context
		user = await getMe();
	}

	return {
		get user()        { return user; },
		get isLoggedIn()  { return user !== null; },
		get isLoading()   { return isLoading; },
		get isRefreshing(){ return isRefreshing; },
		restore,
		login,
		logout,
		handleUnauthorized,
		switchWorkspace,
		/** Manually set user after profile update */
		setUser(u: User) { user = u; },
	};
}

export const auth = createAuthStore();
