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

// GET / - List connections
assertIncludes(docs, "## GET /", "docs document GET /");
assertIncludes(docs, "`200`", "GET / has 200 status code");
assertIncludes(docs, "`401`", "GET / has 401 status code");
assertIncludes(docs, '"items"', "GET / response has items array");
assertIncludes(connApi, "list(", "ConnectionApi has list method");
assertIncludes(connApi, "listConnections(", "ConnectionApi has listConnections method");
assertIncludes(connApi, "/connections", "GET / uses /connections path");
assertIncludes(connApi, 'method: "GET"', "GET / uses GET method");
assertIncludes(connApi, "expectedStatuses: [200]", "GET / expects 200");
assertIncludes(types, "interface ConnectionListParams", "types define ConnectionListParams");
assertIncludes(types, "interface ConnectionListResponse", "types define ConnectionListResponse");
assertIncludes(types, "ConnectionListFailureType", "types define ConnectionListFailureType");

console.log("Connections list-connections contract is aligned.");