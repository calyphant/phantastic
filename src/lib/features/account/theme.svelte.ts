import { resetMode, setMode } from "mode-watcher";
import {
  ACCOUNT,
  browserClient,
  updatePreferences,
  type PreferencesResponse,
} from "#lib/api/index.ts";

export type Theme = PreferencesResponse["theme"];

/** Show the theme: `system` follows the operating system, the others are fixed. */
export function applyTheme(theme: Theme): void {
  if (theme === "system") resetMode();
  else setMode(theme);
}

/**
 * The account menu's choice: shown at once, then written to the preference so the next device
 * and the next sign-in agree (account.md, "Preferences"). A failed write keeps what is shown; the
 * preference wins again at the next load.
 */
export async function chooseTheme(
  theme: Theme,
  save: boolean
): Promise<PreferencesResponse | null> {
  applyTheme(theme);
  if (!save) return null;
  try {
    return await updatePreferences(browserClient(ACCOUNT), { theme });
  } catch {
    return null;
  }
}
