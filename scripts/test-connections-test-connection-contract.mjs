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

// POST /test - Test connection without persisting
assertIncludes(docs, "## POST /test", "docs document POST /test");
assertIncludes(docs, "`200`", "POST /test has 200 status code");
assertIncludes(docs, "`401`", "POST /test has 401 status code");
assertIncludes(docs, "`403`", "POST /test has 403 status code");
assertIncludes(docs, "`422`", "POST /test has 422 status code");
assertIncludes(docs, '"url"', "POST /test request has url field in docs");
assertIncludes(docs, '"success":', "POST /test response has success field in docs");
assertIncludes(connApi, "test(", "ConnectionApi has test method");
assertIncludes(connApi, "testConnection(", "ConnectionApi has testConnection method");
assertIncludes(connApi, "CONNECTIONS_BASE", "POST /test uses CONNECTIONS_BASE constant");
assertIncludes(connApi, "/test", "POST /test uses /test path segment");
assertIncludes(connApi, 'method: "POST"', "POST /test uses POST method");
assertIncludes(connApi, "expectedStatuses: [200]", "POST /test expects 200");
assertIncludes(types, "interface ConnectionTestRequest", "types define ConnectionTestRequest");
assertIncludes(types, "interface ConnectionTestResponse", "types define ConnectionTestResponse");
assertIncludes(types, "ConnectionTestFailureType", "types define ConnectionTestFailureType");

console.log("Connections test-connection contract is aligned.");