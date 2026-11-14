// Build-time public config. Every value is optional on purpose: a missing one disables its feature
// instead of failing a preview build. Read them only through `#lib/env.ts` and `#lib/api/config.ts`.
interface ImportMetaEnv {
  /** Base URL of the API, no path. */
  readonly VITE_API_URL?: string;
  /** Sentry DSN. Empty disables error reporting. */
  readonly VITE_SENTRY_DSN?: string;
  /** Deployment environment. Sentry only reports when this is "production". */
  readonly VITE_APP_ENV?: string;
}
