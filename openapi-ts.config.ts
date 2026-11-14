import { defineConfig } from "@hey-api/openapi-ts";

// `openapi.json` is the wire contract. The scaffold script copies it from the repo it came from.
export default defineConfig({
  input: process.env.OPENAPI_INPUT ?? "./openapi.json",
  output: { path: "src/lib/api/generated", postProcess: ["prettier"] },
  parser: { filters: { tags: { exclude: ["internal"] } } },
  plugins: ["@hey-api/typescript", "@hey-api/client-fetch", "@hey-api/sdk"],
});
