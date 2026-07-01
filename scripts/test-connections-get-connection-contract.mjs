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

// GET /{connection_id} - Get connection
assertIncludes(docs, "## GET /{connection_id}", "docs document GET /{connection_id}");
assertIncludes(docs, "`200`", "GET /{connection_id} has 200 status code");
assertIncludes(docs, "`401`", "GET /{connection_id} has 401 status code");
assertIncludes(docs, "`404`", "GET /{connection_id} has 404 status code");
assertIncludes(docs, '"id":', "GET /{connection_id} response has id field in docs");
assertIncludes(connApi, "get(", "ConnectionApi has get method");
assertIncludes(connApi, "getConnection(", "ConnectionApi has getConnection method");
assertIncludes(connApi, "CONNECTIONS_BASE", "GET /{connection_id} uses CONNECTIONS_BASE constant");
assertIncludes(connApi, "encodeURIComponent(connectionId)", "GET /{connection_id} uses connectionId param");
assertIncludes(connApi, 'method: "GET"', "GET /{connection_id} uses GET method");
assertIncludes(connApi, "expectedStatuses: [200]", "GET /{connection_id} expects 200");
assertIncludes(types, "interface ConnectionResponse", "types define ConnectionResponse");

console.log("Connections get-connection contract is aligned.");