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

// POST /{connection_id}/baseline/retry - Retry baseline
assertIncludes(docs, "## POST /{connection_id}/baseline/retry", "docs document POST /{connection_id}/baseline/retry");
assertIncludes(docs, "`200`", "POST /{connection_id}/baseline/retry has 200 status code");
assertIncludes(docs, "`401`", "POST /{connection_id}/baseline/retry has 401 status code");
assertIncludes(docs, "`403`", "POST /{connection_id}/baseline/retry has 403 status code");
assertIncludes(docs, "`404`", "POST /{connection_id}/baseline/retry has 404 status code");
assertIncludes(docs, '"baseline_state"', "POST /{connection_id}/baseline/retry response has baseline_state field");
assertIncludes(connApi, "retryBaseline(", "ConnectionApi has retryBaseline method");
assertIncludes(connApi, "CONNECTIONS_BASE", "POST /{connection_id}/baseline/retry uses CONNECTIONS_BASE constant");
assertIncludes(connApi, '"baseline/retry",', "POST /{connection_id}/baseline/retry uses baseline/retry action");
assertIncludes(connApi, 'method: "POST"', "POST /{connection_id}/baseline/retry uses POST method");
assertIncludes(connApi, "expectedStatuses: [200]", "POST /{connection_id}/baseline/retry expects 200");
assertIncludes(types, "interface ConnectionResponse", "types define ConnectionResponse");
assertIncludes(types, "ConnectionRetryBaselineFailureType", "types define ConnectionRetryBaselineFailureType");
assertIncludes(connApi, "classifyRetryBaselineFailure", "ConnectionApi has classifyRetryBaselineFailure");

console.log("Connections retry-baseline contract is aligned.");