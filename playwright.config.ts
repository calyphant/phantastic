import { defineConfig } from "@playwright/test";

export default defineConfig({
  testMatch: "**/*.e2e.{ts,js}",
  forbidOnly: !!process.env.CI,
  // One worker: the mocked API keeps what tests write (accounts, notifications, workspaces) in one
  // process, and each test resets it first. Two tests at once would reset and edit each other's.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    // Pre-installed Chromium in cloud sandboxes; CI downloads its own.
    launchOptions: {
      ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
      ...(process.env.PW_NO_SANDBOX ? { args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {}),
    },
  },
  // The mocked backend first, then the production build pointed at it (task 79). The build bakes
  // `VITE_API_URL` in, so the app's server code calls the mock from its own process.
  webServer: [
    {
      command: "pnpm exec tsx e2e/mock-api/server.ts",
      port: 4174,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: process.env.DISABLE_WORKERD
        ? "VITE_API_URL=http://localhost:4174 pnpm exec vite dev --port 4173"
        : "VITE_API_URL=http://localhost:4174 pnpm build && pnpm preview",
      port: 4173,
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
