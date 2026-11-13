import paraglide from "@inlang/paraglide-js/eslint";
import svelte from "eslint-plugin-svelte";
import tsParser from "@typescript-eslint/parser";

export default [
  {
    ignores: [
      "src/paraglide/**",
      "src/lib/api/generated/**",
      "worker-configuration.d.ts",
      "node_modules/**",
      ".wrangler/**",
      ".svelte-kit/**",
      "test-results/**",
    ],
  },
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    plugins: { paraglide, svelte },
    rules: {
      "paraglide/no-dynamic-message-access": ["error", { messageModuleDirectories: ["paraglide"] }],
    },
  },
];
