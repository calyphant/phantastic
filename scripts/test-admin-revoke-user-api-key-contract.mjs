import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const adminApi = readFileSync("src/lib/api/platform/admin.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AdminApi#revokeUserApiKey: verifies the method issues the right
// HTTP verb, hits the right URL template with all path params percent-encoded,
// forwards a request body when the route needs one, and treats the right
// status codes as success -- independent of how admin.md happens to word it.

const method = matchMethodBlock(adminApi, /\n  revokeUserApiKey\(/);

assert.match(method, /this\.authed(?:<[^>]*>)?\(/, "revokeUserApiKey delegates to authed()");
assert.match(method, new RegExp('"DELETE"'), "revokeUserApiKey issues DELETE");
assert.ok(method.includes("`/users/${encodeURIComponent(targetUserId)}/api-keys/${encodeURIComponent(keyId)}`"), "revokeUserApiKey uses expected path template");
assert.match(method, /encodeURIComponent\(targetUserId\)/, "revokeUserApiKey percent-encodes targetUserId in the URL");
assert.match(method, /encodeURIComponent\(keyId\)/, "revokeUserApiKey percent-encodes keyId in the URL");
assert.doesNotMatch(method, /\[\s*(?:201|204|202)\s*\]/, "revokeUserApiKey does not silently accept a non-200 status as success");
assert.doesNotMatch(method, /,\s*body\s*[,)]/, "revokeUserApiKey does not send a body it has no business sending");

const authed = matchMethodBlock(adminApi, /  private authed<T>\(/);
assert.match(authed, /return this\.client\.request<T>\(`\${ADMIN_BASE\}\${path\}`/, "authed() always targets the /admin base path");
assert.match(authed, /auth: token === undefined/, "authed() defers to the ambient token when none is passed explicitly");

assert.ok(
  packageJson.scripts["test:admin-revoke-user-api-key"],
  "package.json registers test:admin-revoke-user-api-key"
);
assert.ok(packageJson.scripts["test:admin"], "package.json includes aggregate test:admin script");
assert.ok(
  packageJson.scripts["test:admin"].includes("npm run test:admin-revoke-user-api-key"),
  "test:admin runs test:admin-revoke-user-api-key"
);

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  return readBalancedBlock(source, start, open);
}

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
}

function findMatchingParen(source, openParenIndex) {
  let depth = 0;
  for (let index = openParenIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(" || char === "{" || char === "[") depth += 1;
    if (char === ")" || char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  assert.fail("Unbalanced parens");
}

function readBalancedBlock(source, start, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail("Missing closing brace");
}
