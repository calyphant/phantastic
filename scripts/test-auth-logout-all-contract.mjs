import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

const docs = read("src/docs/api/auth.md");
const authApi = read("src/lib/api/iam/auth.ts");
const types = read("src/lib/api/types.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include ${needle}`);
}

// Docs: Route exists
assertIncludes(docs, "#### POST /logout/all", "docs route heading");
assertIncludes(docs, "204 No Content", "docs success response");
assertIncludes(docs, "401", "docs 401 error");
assertIncludes(docs, "403", "docs 403 error");

// Types: AuthLogoutAllFailureType
assertIncludes(types, "export type AuthLogoutAllFailureType", "types AuthLogoutAllFailureType");
assertIncludes(types, '"share_guest"', "types share_guest");

// AuthApi: logoutAll method
assertIncludes(authApi, "logoutAll()", "authApi logoutAll method signature");
assertIncludes(authApi, 'method: "POST"', "authApi POST method");
assertIncludes(authApi, "`${AUTH_BASE}/logout/all`", "authApi logout/all URL");
assertIncludes(authApi, "expectedStatuses: [204]", "authApi expected 204");

// AuthApi: classifyLogoutAllFailure
assertIncludes(authApi, "classifyLogoutAllFailure(failure: ApiFailure)", "authApi classifyLogoutAllFailure");
assertIncludes(authApi, 'failure.meta.status === 403', "authApi 403 handling");
assertIncludes(authApi, 'failure.meta.status === 429', "authApi 429 handling");
assertIncludes(authApi, 'failure.meta.status === 503', "authApi 503 handling");

console.log("Auth logout-all contract is aligned.");