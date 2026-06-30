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

// POST /{connection_id}/baseline/reonboard - Reonboard baseline
assertIncludes(docs, "## POST /{connection_id}/baseline/reonboard", "docs document POST /{connection_id}/baseline/reonboard");
assertIncludes(docs, "`200`", "POST /{connection_id}/baseline/reonboard has 200 status code");
assertIncludes(docs, "`401`", "POST /{connection_id}/baseline/reonboard has 401 status code");
assertIncludes(docs, "`403`", "POST /{connection_id}/baseline/reonboard has 403 status code");
assertIncludes(docs, "`404`", "POST /{connection_id}/baseline/reonboard has 404 status code");
assertIncludes(docs, "`409`", "POST /{connection_id}/baseline/reonboard has 409 status code");
assertIncludes(docs, "`422`", "POST /{connection_id}/baseline/reonboard has 422 status code");
assertIncludes(docs, '"reason"', "POST /{connection_id}/baseline/reonboard has reason field in docs");
assertIncludes(docs, '"baseline_state"', "POST /{connection_id}/baseline/reonboard response has baseline_state");
assertIncludes(connApi, "reonboardBaseline(", "ConnectionApi has reonboardBaseline method");
assertIncludes(connApi, "CONNECTIONS_BASE", "POST /{connection_id}/baseline/reonboard uses CONNECTIONS_BASE constant");
assertIncludes(connApi, "/baseline/reonboard", "POST /{connection_id}/baseline/reonboard uses /baseline/reonboard path segment");
assertIncludes(connApi, 'method: "POST"', "POST /{connection_id}/baseline/reonboard uses POST method");
assertIncludes(connApi, "expectedStatuses: [200, 409]", "POST /{connection_id}/baseline/reonboard expects 200 or 409");
assertIncludes(types, "interface ConnectionReonboardBaselineRequest", "types define ConnectionReonboardBaselineRequest");
assertIncludes(types, "interface ConnectionResponse", "types define ConnectionResponse");
assertIncludes(types, "ConnectionReonboardBaselineFailureType", "types define ConnectionReonboardBaselineFailureType");
assertIncludes(connApi, "classifyReonboardBaselineFailure", "ConnectionApi has classifyReonboardBaselineFailure");

console.log("Connections reonboard-baseline contract is aligned.");