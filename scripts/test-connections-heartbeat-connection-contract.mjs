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

// POST /{connection_id}/heartbeat - Heartbeat connection
assertIncludes(docs, "## POST /{connection_id}/heartbeat", "docs document POST /{connection_id}/heartbeat");
assertIncludes(docs, "`202`", "POST /{connection_id}/heartbeat has 202 status code");
assertIncludes(docs, "`401`", "POST /{connection_id}/heartbeat has 401 status code");
assertIncludes(docs, "`404`", "POST /{connection_id}/heartbeat has 404 status code");
assertIncludes(docs, '"acknowledged"', "POST /{connection_id}/heartbeat response has acknowledged field");
assertIncludes(connApi, "heartbeat(", "ConnectionApi has heartbeat method");
assertIncludes(connApi, "heartbeatConnection(", "ConnectionApi has heartbeatConnection method");
assertIncludes(connApi, "CONNECTIONS_BASE", "POST /{connection_id}/heartbeat uses CONNECTIONS_BASE constant");
assertIncludes(connApi, '"heartbeat",', "POST /{connection_id}/heartbeat uses heartbeat action");
assertIncludes(connApi, 'method: "POST"', "POST /{connection_id}/heartbeat uses POST method");
assertIncludes(connApi, "[202]", "POST /{connection_id}/heartbeat expects 202");
assertIncludes(types, "interface ConnectionHeartbeatResponse", "types define ConnectionHeartbeatResponse");
assertIncludes(types, "ConnectionHeartbeatFailureType", "types define ConnectionHeartbeatFailureType");

console.log("Connections heartbeat-connection contract is aligned.");