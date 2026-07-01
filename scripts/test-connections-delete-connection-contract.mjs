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

// DELETE /{connection_id} - Delete connection
assertIncludes(docs, "## DELETE /{connection_id}", "docs document DELETE /{connection_id}");
assertIncludes(docs, "`204`", "DELETE /{connection_id} has 204 status code");
assertIncludes(docs, "`401`", "DELETE /{connection_id} has 401 status code");
assertIncludes(docs, "`403`", "DELETE /{connection_id} has 403 status code");
assertIncludes(docs, "`404`", "DELETE /{connection_id} has 404 status code");
assertIncludes(connApi, "delete(", "ConnectionApi has delete method");
assertIncludes(connApi, "deleteConnection(", "ConnectionApi has deleteConnection method");
assertIncludes(connApi, "CONNECTIONS_BASE", "DELETE /{connection_id} uses CONNECTIONS_BASE constant");
assertIncludes(connApi, "encodeURIComponent(connectionId)", "DELETE /{connection_id} uses connectionId param");
assertIncludes(connApi, 'method: "DELETE"', "DELETE /{connection_id} uses DELETE method");
assertIncludes(connApi, "expectedStatuses: [204]", "DELETE /{connection_id} expects 204");
assertIncludes(types, "ConnectionDeleteFailureType", "types define ConnectionDeleteFailureType");

console.log("Connections delete-connection contract is aligned.");