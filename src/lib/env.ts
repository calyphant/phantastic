/** Read once here so the rest of the app never touches `import.meta.env` (see `src/env.d.ts`). */
export const SENTRY_DSN: string | undefined = import.meta.env.VITE_SENTRY_DSN || undefined;
export const APP_ENV: string = import.meta.env.VITE_APP_ENV || "development";
