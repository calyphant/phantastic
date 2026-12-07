import { paraglideVitePlugin } from "@inlang/paraglide-js";
import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { playwright } from "@vitest/browser-playwright";
import tailwindcss from "@tailwindcss/vite";
import { msw } from "msw/vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ command }) => ({
  plugins: [
    // Compiles messages/*.json into src/paraglide. The URL strategy puts the locale in the path
    // (/de/...), with a cookie to remember the choice and the base locale as the last resort.
    paraglideVitePlugin({
      project: "./project.inlang",
      outdir: "./src/paraglide",
      strategy: ["url", "cookie", "baseLocale"],
    }),
    tailwindcss(),
    // SvelteKit 3 has no svelte.config.js: the configuration is passed here.
    sveltekit({
      // The adapter starts workerd's platformProxy only for `vite dev` and `vite preview`, which
      // Vitest and kernels without 48-bit VA (e.g. Android proot) cannot run. A build never
      // starts it and needs the adapter to emit `.svelte-kit/cloudflare`, so it always keeps it:
      // without one, `vite build` still exits 0 with nothing to deploy.
      adapter:
        command === "serve" && (process.env.VITEST || process.env.DISABLE_WORKERD)
          ? undefined
          : adapter(),
      compilerOptions: {
        // Runes mode for the project, not for libraries.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
    }),
  ],
  // elkjs ships a web-worker build that Vite's pre-bundler breaks, and SSR must bundle it.
  optimizeDeps: { exclude: ["elkjs"] },
  ssr: { noExternal: ["elkjs"] },
  test: {
    expect: { requireAssertions: true },
    maxWorkers: process.env.DISABLE_WORKERD ? 2 : undefined,
    projects: [
      {
        extends: "./vite.config.ts",
        // Serves mockServiceWorker.js to the browser project only; the app build never sees it.
        plugins: [msw({ mode: "worker-only" })],
        test: {
          name: "client",
          setupFiles: ["src/lib/testing/api/worker.setup.ts"],

          browser: {
            enabled: true,
            // PW_CHROMIUM_PATH points at a pre-installed Chromium in sandboxes that cannot download one.
            provider: playwright({
              launchOptions: {
                executablePath: process.env.PW_CHROMIUM_PATH || undefined,
                args: process.env.PW_NO_SANDBOX
                  ? ["--no-sandbox", "--disable-dev-shm-usage"]
                  : undefined,
              },
            }),
            instances: [{ browser: "chromium", headless: true }],
          },
          include: ["src/**/*.svelte.{test,spec}.{js,ts}"],
        },
      },
      {
        extends: "./vite.config.ts",
        test: {
          name: "server",
          environment: "node",
          setupFiles: ["src/lib/testing/api/server.setup.ts"],
          include: ["src/**/*.{test,spec}.{js,ts}"],
          exclude: ["src/**/*.svelte.{test,spec}.{js,ts}"],
        },
      },
    ],
  },
}));
