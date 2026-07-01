import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/connections.md");
const connApi = read("src/lib/api/engine/connection.ts");
const types = read("src/lib/api/types.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include "${needle}"`);
}

// Tests verifying:
// 1. Route exists in docs (heading, status codes)
// 2. Request types exist in types.ts
// 3. Response types exist in types.ts  
// 4. Method exists in ConnectionApi
// 5. URL path is correct
// 6. HTTP method is correct
// 7. Expected status codes are correct

// PATCH /{connection_id} - Update connection
assertIncludes(docs, "## PATCH /{connection_id}", "docs document PATCH /{connection_id}");
assertIncludes(docs, "`200`", "PATCH /{connection_id} has 200 status code");
assertIncludes(docs, "`401`", "PATCH /{connection_id} has 401 status code");
assertIncludes(docs, "`403`", "PATCH /{connection_id} has 403 status code");
assertIncludes(docs, "`404`", "PATCH /{connection_id} has 404 status code");
assertIncludes(docs, "`409`", "PATCH /{connection_id} has 409 status code");
assertIncludes(docs, "`422`", "PATCH /{connection_id} has 422 status code");
assertIncludes(docs, '"name"', "PATCH /{connection_id} request has name field in docs");
assertIncludes(docs, '"id":', "PATCH /{connection_id} response has id field in docs");
assertIncludes(connApi, "update(", "ConnectionApi has update method");
assertIncludes(connApi, "updateConnection(", "ConnectionApi has updateConnection method");
assertIncludes(connApi, "CONNECTIONS_BASE", "PATCH /{connection_id} uses CONNECTIONS_BASE constant");
assertIncludes(connApi, "encodeURIComponent(connectionId)", "PATCH /{connection_id} uses connectionId param");
assertIncludes(connApi, 'method: "PATCH"', "PATCH /{connection_id} uses PATCH method");
assertIncludes(connApi, "expectedStatuses: [200]", "PATCH /{connection_id} expects 200");
assertIncludes(types, "interface ConnectionUpdateRequest", "types define ConnectionUpdateRequest");
assertIncludes(types, "interface ConnectionResponse", "types define ConnectionResponse");
assertIncludes(types, "ConnectionUpdateFailureType", "types define ConnectionUpdateFailureType");

console.log("Connections update-connection contract is aligned.");