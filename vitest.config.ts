import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import path from "node:path";

// Testing SvelteKit rune modules (.svelte.ts) requires the Svelte plugin so
// $state/$derived compile down to the runtime signals API. Kept separate from
// vite.config.ts to avoid pulling SvelteKit's full pipeline into test runs.
export default defineConfig({
  plugins: [svelte()],
  resolve: {
    alias: {
      $lib: path.resolve(__dirname, "src/lib"),
    },
    conditions: ["browser"],
  },
  test: {
    include: [
      "scripts/contracts.test.mjs",
      "scripts/**/*.test.ts",
      "src/**/*.test.ts",
    ],
    root: ".",
  },
});
