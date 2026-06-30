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

// POST /{connection_id}/ping - Ping connection
assertIncludes(docs, "## POST /{connection_id}/ping", "docs document POST /{connection_id}/ping");
assertIncludes(docs, "`200`", "POST /{connection_id}/ping has 200 status code");
assertIncludes(docs, "`401`", "POST /{connection_id}/ping has 401 status code");
assertIncludes(docs, "`403`", "POST /{connection_id}/ping has 403 status code");
assertIncludes(docs, "`404`", "POST /{connection_id}/ping has 404 status code");
assertIncludes(docs, '"success":', "POST /{connection_id}/ping response has success field");
assertIncludes(connApi, "ping(", "ConnectionApi has ping method");
assertIncludes(connApi, "pingConnection(", "ConnectionApi has pingConnection method");
assertIncludes(connApi, "CONNECTIONS_BASE", "POST /{connection_id}/ping uses CONNECTIONS_BASE constant");
assertIncludes(connApi, '"ping",', "POST /{connection_id}/ping uses ping action");
assertIncludes(connApi, 'method: "POST"', "POST /{connection_id}/ping uses POST method");
assertIncludes(connApi, "expectedStatuses: [200]", "POST /{connection_id}/ping expects 200");
assertIncludes(types, "interface ConnectionPingResponse", "types define ConnectionPingResponse");
assertIncludes(types, "ConnectionPingFailureType", "types define ConnectionPingFailureType");

console.log("Connections ping-connection contract is aligned.");