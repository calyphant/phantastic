import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeContracts = [
  ["GET /me", "getMe", "test:users-get-me"],
  ["DELETE /me", "deleteMe", "test:users-delete-me"],
  ["PATCH /me", "patchMe", "test:users-patch-me"],
  ["GET /avatar-options", "getAvatarOptions", "test:users-avatar-options"],
  ["POST /me/avatar", "uploadAvatar", "test:users-upload-avatar"],
  ["DELETE /me/avatar", "deleteAvatar", "test:users-delete-avatar"],
  ["GET /me/preferences", "getPreferences", "test:users-get-preferences"],
  ["PATCH /me/preferences", "patchPreferences", "test:users-patch-preferences"],
  ["GET /me/api-keys", "getApiKeys", "test:users-get-api-keys"],
  ["POST /me/api-keys", "createApiKey", "test:users-create-api-key"],
  ["DELETE /me/api-keys/{key_id}", "deleteApiKey", "test:users-delete-api-key"],
];

const documentedRoutes = [...usersDoc.matchAll(/^####\s+([A-Z]+\s+[^\n]+)/gm)].map(
  ([, route]) => route
);
assert.deepEqual(
  documentedRoutes,
  routeContracts.map(([route]) => route),
  "Users API docs and frontend route registry must stay in lockstep"
);

for (const [route, method, scriptName] of routeContracts) {
  assert.match(usersDoc, new RegExp(`^#### ${escapeRegExp(route)}$`, "m"), `doc includes ${route}`);
  assert.match(usersApi, new RegExp(`\\n  ${method}\\(`), `UsersApi includes ${method}`);
  assert.ok(packageJson.scripts[scriptName], `package.json includes ${scriptName}`);
}

assert.ok(packageJson.scripts["test:users"], "package.json includes aggregate test:users script");
for (const [, , scriptName] of routeContracts) {
  assert.ok(
    packageJson.scripts["test:users"].includes(`npm run ${scriptName}`),
    `test:users runs ${scriptName}`
  );
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
