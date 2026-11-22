import prettier from "eslint-config-prettier";
import js from "@eslint/js";
import svelte from "eslint-plugin-svelte";
import { defineConfig } from "eslint/config";
import globals from "globals";
import ts from "typescript-eslint";

export default defineConfig(
  {
    ignores: [
      "src/paraglide/**",
      "src/lib/api/generated/**",
      "worker-configuration.d.ts",
      ".svelte-kit/**",
      ".wrangler/**",
      "test-results/**",
      // Agent tooling, not app code.
      ".trail/**",
    ],
  },
  js.configs.recommended,
  ts.configs.recommended,
  svelte.configs.recommended,
  prettier,
  svelte.configs.prettier,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      "no-undef": "off",
      // Locale-prefixed links are built with localizeHref(), which the rule cannot see through.
      "svelte/no-navigation-without-resolve": ["error", { ignoreLinks: true }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { varsIgnorePattern: "^_", argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // The generated client is wrapped once in src/lib/api so auth, errors and token scope are
    // applied in one place. Everything else imports from #lib/api/index.ts. The test harness in
    // src/lib/testing is the one other reader: mocks are typed by the wire contract (C2).
    ignores: ["src/lib/api/**", "src/lib/testing/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/api/generated", "**/api/generated/*"],
              message: "Import from #lib/api/index.ts, never from the generated client.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/*.svelte", "**/*.svelte.ts", "**/*.svelte.js"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        extraFileExtensions: [".svelte"],
        parser: ts.parser,
      },
    },
  }
);
