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

// POST / - Create connection
assertIncludes(docs, "## POST /", "docs document POST /");
assertIncludes(docs, "`201`", "POST / has 201 status code");
assertIncludes(docs, "`401`", "POST / has 401 status code");
assertIncludes(docs, "`403`", "POST / has 403 status code");
assertIncludes(docs, "`409`", "POST / has 409 status code");
assertIncludes(docs, "`422`", "POST / has 422 status code");
assertIncludes(docs, '"url"', "POST / request has url field in docs");
assertIncludes(docs, '"name"', "POST / request has name field in docs");
assertIncludes(docs, '"id":', "POST / response has id field in docs");
assertIncludes(connApi, "create(", "ConnectionApi has create method");
assertIncludes(connApi, "createConnection(", "ConnectionApi has createConnection method");
assertIncludes(connApi, "/connections", "POST / uses /connections path");
assertIncludes(connApi, 'method: "POST"', "POST / uses POST method");
assertIncludes(connApi, "expectedStatuses: [201]", "POST / expects 201");
assertIncludes(types, "interface ConnectionCreateRequest", "types define ConnectionCreateRequest");
assertIncludes(types, "interface ConnectionResponse", "types define ConnectionResponse");
assertIncludes(types, "ConnectionCreateFailureType", "types define ConnectionCreateFailureType");

console.log("Connections create-connection contract is aligned.");