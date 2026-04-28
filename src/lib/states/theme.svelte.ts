/**
 * src/lib/states/theme.svelte.ts
 *
 * Reactive theme management — dark / light / system toggle.
 *
 * Works in three layers:
 *
 *  1. DOM: toggles `.dark` / `.light` on `document.documentElement`.
 *     (The anti-FOUC script in app.html handles the initial paint before JS
 *     loads — this module takes over once the app mounts.)
 *
 *  2. localStorage: persists `calyph:theme` so the anti-FOUC script reads
 *     the correct value on the next page load.
 *
 *  3. Preferences API: when a token is available, syncs the preference to the
 *     backend so the setting follows the user across devices.
 *
 * ── Usage ─────────────────────────────────────────────────────────────────────
 *
 *   // In the workspace layout, after session is available:
 *   $effect(() => {
 *     themeState.init(data.session.accessToken);
 *     return () => themeState.destroy();
 *   });
 *
 *   // In a settings component:
 *   <button onclick={() => themeState.setTheme('dark')}>Dark</button>
 *   <button onclick={() => themeState.setTheme('light')}>Light</button>
 *   <button onclick={() => themeState.setTheme('system')}>System</button>
 *
 * ── Note on "system" ──────────────────────────────────────────────────────────
 * "system" reads `prefers-color-scheme` via matchMedia and applies dark/light
 * accordingly. A matchMedia listener updates the DOM class if the OS theme
 * changes while the app is open.
 */

export type ThemeValue = "light" | "dark" | "system";

const STORAGE_KEY = "calyph:theme";

function applyTheme(theme: ThemeValue): void {
  if (typeof document === "undefined") return;

  const isDark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  document.documentElement.classList.toggle("dark", isDark);
  document.documentElement.classList.toggle("light", !isDark);
}

export const themeState = $state({
  current: "system" as ThemeValue,
  syncing: false,

  _token: null as string | null,
  _mediaQuery: null as MediaQueryList | null,
  _mediaListener: null as (() => void) | null,

  // ── Derived ────────────────────────────────────────────────────────────

  get isDark(): boolean {
    if (themeState.current === "dark") return true;
    if (themeState.current === "light") return false;
    // "system" — read media query if available, default to light
    return themeState._mediaQuery?.matches ?? false;
  },

  // ── Init / destroy ─────────────────────────────────────────────────────

  /**
   * Call once on app mount (after session is available).
   * Reads localStorage for the current theme, applies it, and starts the
   * system-theme media listener.
   *
   * @param token  Optional access token — if provided, preference changes
   *               will be synced to the backend.
   */
  init(token?: string | null): void {
    themeState._token = token ?? null;

    // Read persisted theme
    let stored: ThemeValue = "system";
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === "dark" || raw === "light" || raw === "system") {
        stored = raw;
      }
    } catch {
      // localStorage unavailable (private browsing edge case)
    }
    themeState.current = stored;
    applyTheme(stored);

    // System theme media listener
    if (typeof window !== "undefined") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      themeState._mediaQuery = mq;

      const onSystemChange = () => {
        if (themeState.current === "system") {
          applyTheme("system");
        }
      };
      themeState._mediaListener = onSystemChange;
      mq.addEventListener("change", onSystemChange);
    }
  },

  destroy(): void {
    if (themeState._mediaQuery && themeState._mediaListener) {
      themeState._mediaQuery.removeEventListener("change", themeState._mediaListener);
    }
    themeState._mediaQuery = null;
    themeState._mediaListener = null;
    themeState._token = null;
  },

  // ── Set theme ──────────────────────────────────────────────────────────

  /**
   * Change the active theme.
   *
   * Immediately applies the DOM class and persists to localStorage.
   * If a token was supplied in init(), also syncs to the preferences API
   * (fire-and-forget — UI does not wait for the API response).
   */
  async setTheme(theme: ThemeValue): Promise<void> {
    themeState.current = theme;
    applyTheme(theme);

    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore localStorage write failures
    }

    if (themeState._token) {
      themeState.syncing = true;
      try {
        const { users } = await import("$lib/api/index.js");
        await users.updatePreferences(
          { updates: { theme } },
          { token: themeState._token }
        );
      } catch {
        // Non-fatal — localStorage is the source of truth for the next load
      } finally {
        themeState.syncing = false;
      }
    }
  },

  /**
   * Called after loading user preferences from the API on session start.
   * Applies the server-side preference without triggering an API sync.
   */
  applyFromPreferences(theme: ThemeValue): void {
    themeState.current = theme;
    applyTheme(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore
    }
  },
});