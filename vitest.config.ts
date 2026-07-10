import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["scripts/contracts.test.mjs", "scripts/**/*.test.ts"],
    root: ".",
  },
});
