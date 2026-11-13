import { defineEnvVars } from "@sveltejs/kit/env";

// Every value is optional on purpose: a missing one disables its feature (no Sentry, same-origin
// API) instead of failing a preview build. See `.env.example`.
export const variables = defineEnvVars({
  PUBLIC_API_BASE_URL: {
    public: true,
    description: "Base URL of the Calyphant API. The client appends /api/v1 itself.",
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
