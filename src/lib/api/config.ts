/**
 * The backend host without a path: the generated routes already start with `/api/v1`. It is
 * build-time and public (`VITE_API_URL`), read through `import.meta.env` so a missing value
 * disables a feature instead of failing the build, and fails here, loudly, on first use. In dev it
 * falls back to the local API.
 */
export function apiBase(): string {
  const url = (import.meta.env.VITE_API_URL ?? "").trim().replace(/\/+$/, "");
  if (url) return url;
  if (import.meta.env.DEV) return "http://localhost:8000";
  throw new Error("VITE_API_URL is not set");
}
