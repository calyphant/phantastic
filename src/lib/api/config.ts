import { PUBLIC_API_BASE_URL } from "$app/env/public";

/**
 * The backend host without a path: the generated routes already start with `/api/v1`. Empty is a
 * misconfiguration, so it fails here, loudly, on first use instead of sending requests to the app's
 * own origin.
 */
export function apiBase(): string {
  const url = PUBLIC_API_BASE_URL.trim().replace(/\/+$/, "");
  if (!url) throw new Error("PUBLIC_API_BASE_URL is not set");
  return url;
}
