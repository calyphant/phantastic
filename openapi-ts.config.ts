import { defineConfig } from "@hey-api/openapi-ts";

// `openapi.json` is the wire contract (C2). Set OPENAPI_INPUT to generate from another file.
export default defineConfig({
  input: process.env.OPENAPI_INPUT ?? "./openapi.json",
  output: { path: "src/lib/api/generated", postProcess: ["prettier"] },
  parser: {
    filters: {
      // Server-to-server routes. The console never calls them.
      tags: { exclude: ["internal"] },
    },
  },
  plugins: ["@hey-api/typescript", "@hey-api/client-fetch", "@hey-api/sdk"],
});
