import { defineEnvVars } from "@sveltejs/kit/env";

// Every value is optional on purpose: a missing one disables its feature instead of failing a
// preview build. Read them from `$app/env/public`, never from `import.meta.env` or `$env/*`.
export const variables = defineEnvVars({
  PUBLIC_API_BASE_URL: {
    public: true,
    description: "Base URL of the API, no path.",
    schema: (value) => value ?? "",
  },
  PUBLIC_SENTRY_DSN: {
    public: true,
    static: true,
    description: "Sentry DSN. Empty disables error reporting.",
    schema: (value) => value || undefined,
  },
  PUBLIC_APP_ENV: {
    public: true,
    static: true,
    description: 'Deployment environment. Sentry only reports when this is "production".',
    schema: (value) => value || "development",
  },
});
