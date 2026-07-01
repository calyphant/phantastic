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

// POST /{connection_id}/refresh - Refresh connection
assertIncludes(docs, "## POST /{connection_id}/refresh", "docs document POST /{connection_id}/refresh");
assertIncludes(docs, "`200`", "POST /{connection_id}/refresh has 200 status code");
assertIncludes(docs, "`401`", "POST /{connection_id}/refresh has 401 status code");
assertIncludes(docs, "`403`", "POST /{connection_id}/refresh has 403 status code");
assertIncludes(docs, "`404`", "POST /{connection_id}/refresh has 404 status code");
assertIncludes(docs, '"status":', "POST /{connection_id}/refresh response has status field");
assertIncludes(connApi, "refresh(", "ConnectionApi has refresh method");
assertIncludes(connApi, "refreshConnection(", "ConnectionApi has refreshConnection method");
assertIncludes(connApi, "CONNECTIONS_BASE", "POST /{connection_id}/refresh uses CONNECTIONS_BASE constant");
assertIncludes(connApi, '"refresh",', "POST /{connection_id}/refresh uses refresh action");
assertIncludes(connApi, 'method: "POST"', "POST /{connection_id}/refresh uses POST method");
assertIncludes(connApi, "expectedStatuses: [200]", "POST /{connection_id}/refresh expects 200");
assertIncludes(types, "interface ConnectionResponse", "types define ConnectionResponse");
assertIncludes(types, "ConnectionRefreshFailureType", "types define ConnectionRefreshFailureType");

console.log("Connections refresh-connection contract is aligned.");