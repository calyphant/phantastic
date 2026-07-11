// src/lib/stores/theme.svelte.ts
import { browser } from '$app/environment';

type Theme = 'light' | 'dark';
const THEME_KEY = 'calyphant-theme';

function createThemeStore() {
  const getInitial = (): Theme => {
    if (!browser) return 'dark';
    const stored = localStorage.getItem(THEME_KEY) as Theme | null;
    if (stored) return stored;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };

  const initialTheme = getInitial();
  let theme = $state<Theme>(initialTheme);

  // Apply to DOM
  function apply(t: Theme) {
    if (!browser) return;
    document.documentElement.classList.toggle('dark', t === 'dark');
    document.documentElement.classList.toggle('light', t === 'light');
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem(THEME_KEY, t);
  }

  // Init on first load
  if (browser) apply(initialTheme);

  return {
    get current() { return theme; },
    get isDark() { return theme === 'dark'; },
    toggle() {
      theme = theme === 'dark' ? 'light' : 'dark';
      apply(theme);
    },
    set(t: Theme) {
      theme = t;
      apply(t);
    },
  };
}

export const themeStore = createThemeStore();
