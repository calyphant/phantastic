import { defineConfig } from "@hey-api/openapi-ts";

// `openapi.json` is the wire contract. The scaffold script copies it from the repo it came from.
export default defineConfig({
  input: process.env.OPENAPI_INPUT ?? "./openapi.json",
  output: { path: "src/lib/api/generated", postProcess: ["prettier"] },
  parser: {
    filters: {
      // The workspace socket frames (`WorkspaceServerMessage` and the events under it) are published
      // as schemas with no path, since OpenAPI cannot describe a WebSocket route. They are orphans
      // by construction, so orphans are kept. `PullEnvelope` is the one orphan that belongs to an
      // `internal` route and is left out with the tag.
      orphans: true,
      schemas: { exclude: ["PullEnvelope"] },
      tags: { exclude: ["internal"] },
    },
  },
  // `zod` gives runtime schemas: socket frames are parsed with them at the boundary, and forms
  // mirror the schema's constraints from them instead of restating lengths and patterns by hand.
  plugins: ["@hey-api/typescript", "@hey-api/client-fetch", "@hey-api/sdk", "zod"],
});
