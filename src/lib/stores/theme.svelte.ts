// src/lib/stores/theme.svelte.ts
/**
 * Theme Store
 *
 * Manages light/dark/system theme preference.
 * - Persists to localStorage under the key "calyph:theme"
 * - Applies .dark class to <html> synchronously to prevent flash
 * - Reacts to OS preference changes when mode is "system"
 *
 * Usage:
 *   import { theme } from '$lib/stores/theme.svelte';
 *   theme.set('dark');
 *   theme.resolved   // → 'dark' | 'light'
 *   theme.current    // → 'dark' | 'light' | 'system'
 */

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'calyph:theme';
const DEFAULT_MODE: ThemeMode = 'system';

function getInitialMode(): ThemeMode {
	if (typeof localStorage === 'undefined') return DEFAULT_MODE;
	const stored = localStorage.getItem(STORAGE_KEY) as ThemeMode | null;
	if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
	return DEFAULT_MODE;
}

function resolveMode(mode: ThemeMode): ResolvedTheme {
	if (mode !== 'system') return mode;
	if (typeof window === 'undefined') return 'light';
	return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyToDocument(resolved: ResolvedTheme) {
	if (typeof document === 'undefined') return;
	const html = document.documentElement;
	if (resolved === 'dark') {
		html.classList.add('dark');
		html.classList.remove('light');
	} else {
		html.classList.add('light');
		html.classList.remove('dark');
	}
	// Remove the FOUC-prevention visibility: hidden set in app.css
	html.style.visibility = '';
}

function createThemeStore() {
	let current = $state<ThemeMode>(getInitialMode());
	const resolved = $derived<ResolvedTheme>(resolveMode(current));

	// Watch OS preference changes when in system mode
	let mediaQuery: MediaQueryList | null = null;
	let mediaListener: ((e: MediaQueryListEvent) => void) | null = null;

	function attachMediaWatcher() {
		if (typeof window === 'undefined') return;
		mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		mediaListener = () => {
			if (current === 'system') {
				applyToDocument(resolveMode('system'));
			}
		};
		mediaQuery.addEventListener('change', mediaListener);
	}

	function detachMediaWatcher() {
		if (mediaQuery && mediaListener) {
			mediaQuery.removeEventListener('change', mediaListener);
			mediaQuery = null;
			mediaListener = null;
		}
	}

	function set(mode: ThemeMode) {
		current = mode;
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(STORAGE_KEY, mode);
		}
		applyToDocument(resolved);

		if (mode === 'system') {
			detachMediaWatcher();
			attachMediaWatcher();
		} else {
			detachMediaWatcher();
		}
	}

	function toggle() {
		// Cycle: light → dark → system → light
		const next: ThemeMode = current === 'light' ? 'dark' : current === 'dark' ? 'system' : 'light';
		set(next);
	}

	function toggleSimple() {
		// Simple two-state toggle: resolves current then flips
		set(resolved === 'dark' ? 'light' : 'dark');
	}

	/** Call once on client mount inside root +layout.svelte */
	function init() {
		applyToDocument(resolved);
		if (current === 'system') attachMediaWatcher();
	}

	return {
		get current() { return current; },
		get resolved() { return resolved; },
		get isDark() { return resolved === 'dark'; },
		get isLight() { return resolved === 'light'; },
		set,
		toggle,
		toggleSimple,
		init,
	};
}

export const theme = createThemeStore();

// ── Inline script string for <svelte:head> to prevent FOUC ──────────────────
// Paste this into app.html inside <head> BEFORE any CSS loads:
//
//   <script>
//     (function(){
//       var s = localStorage.getItem('calyph:theme');
//       var d = document.documentElement;
//       var dark = s === 'dark' || (!s && window.matchMedia('(prefers-color-scheme: dark)').matches);
//       d.classList.add(dark ? 'dark' : 'light');
//     })();
//   </script>
//
// This ensures the correct class is on <html> before the first paint.
export const ANTI_FOUC_SCRIPT = `(function(){var s=localStorage.getItem('calyph:theme');var d=document.documentElement;var dark=s==='dark'||(!s&&window.matchMedia('(prefers-color-scheme: dark)').matches);d.classList.add(dark?'dark':'light');})();`;
