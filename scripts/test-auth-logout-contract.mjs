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
assertIncludes(docs, "#### POST /logout", "docs route heading");
assertIncludes(docs, "`refresh_token`", "docs request body field");
assertIncludes(docs, "204 No Content", "docs success response");
assertIncludes(docs, "401", "docs 401 error");
assertIncludes(docs, "403", "docs 403 error");
assertIncludes(docs, "422", "docs 422 error");

// Types: AuthLogoutRequest
assertIncludes(types, "export interface AuthLogoutRequest", "types AuthLogoutRequest");
assertIncludes(types, "refresh_token: string", "types refresh_token field");

// Types: AuthLogoutFailureType
assertIncludes(types, "export type AuthLogoutFailureType", "types AuthLogoutFailureType");
assertIncludes(types, '"validation"', "types validation");
assertIncludes(types, '"invalid_or_expired_token"', "types invalid_or_expired_token");
assertIncludes(types, '"invalid_token_type"', "types invalid_token_type");
assertIncludes(types, '"token_not_owned"', "types token_not_owned");
assertIncludes(types, '"token_not_revocable"', "types token_not_revocable");
assertIncludes(types, '"share_guest"', "types share_guest");

// AuthApi: logout method
assertIncludes(authApi, "logout(body: AuthLogoutRequest)", "authApi logout method signature");
assertIncludes(authApi, 'method: "POST"', "authApi POST method");
assertIncludes(authApi, "`${AUTH_BASE}/logout`", "authApi logout URL");
assertIncludes(authApi, "expectedStatuses: [204]", "authApi expected 204");
assertIncludes(authApi, "validateLogoutInput", "authApi uses validateLogoutInput");

// AuthApi: classifyLogoutFailure
assertIncludes(authApi, "classifyLogoutFailure(failure: ApiFailure)", "authApi classifyLogoutFailure");
assertIncludes(authApi, 'failure.meta.status === 422', "authApi 422 handling");
assertIncludes(authApi, 'failure.meta.status === 403', "authApi 403 handling");
assertIncludes(authApi, 'failure.meta.status === 429', "authApi 429 handling");
assertIncludes(authApi, 'failure.meta.status === 503', "authApi 503 handling");

// Validation: validateLogoutInput
assertIncludes(authApi, "function validateLogoutInput(body: AuthLogoutRequest)", "authApi validateLogoutInput function");
assertIncludes(authApi, "validateRefreshToken(body.refresh_token)", "authApi validates refresh_token");

console.log("Auth logout contract is aligned.");