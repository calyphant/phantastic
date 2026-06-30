import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const authDoc = readFileSync("src/docs/api/auth.md", "utf8");
const authApi = readFileSync("src/lib/api/iam/auth.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeContracts = [
  ["POST /register `[public]`", "register", "test:auth-register"],
  ["POST /verify-email `[public]`", "verifyEmail", "test:auth-verify-email"],
  ["POST /resend-verification `[public]`", "resendVerification", "test:auth-resend-verification"],
  ["POST /login `[public]`", "login", "test:auth-login"],
  ["POST /change-password `[authenticated]`", "changePassword", "test:auth-change-password"],
  [
    "POST /change-email/request `[authenticated]`",
    "requestEmailChange",
    "test:auth-change-email-request",
  ],
  ["POST /change-email/confirm `[public]`", "confirmEmailChange", "test:auth-change-email-confirm"],
  ["POST /logout `[authenticated]`", "logout", "test:auth-logout"],
  ["POST /logout/all `[authenticated]`", "logoutAll", "test:auth-logout-all"],
  ["POST /refresh `[public]`", "refresh", "test:auth-refresh"],
  ["POST /forgot-password `[public]`", "forgotPassword", "test:auth-forgot-password"],
  ["POST /reset-password `[public]`", "resetPassword", "test:auth-reset-password"],
];

const documentedRoutes = [...authDoc.matchAll(/^####\s+([A-Z]+\s+[^\n]+)/gm)].map(
  ([, route]) => route
);
assert.deepEqual(
  documentedRoutes,
  routeContracts.map(([route]) => route),
  "Auth API docs and frontend route registry must stay in lockstep"
);

for (const [route, method, scriptName] of routeContracts) {
  assert.match(authDoc, new RegExp(`^#### ${escapeRegExp(route)}$`, "m"), `doc includes ${route}`);
  assert.match(authApi, new RegExp(`\\n  ${method}\\(`), `AuthApi includes ${method}`);
  assert.ok(packageJson.scripts[scriptName], `package.json includes ${scriptName}`);
}

assert.ok(packageJson.scripts["test:auth"], "package.json includes aggregate test:auth script");
for (const [, , scriptName] of routeContracts) {
  assert.ok(
    packageJson.scripts["test:auth"].includes(`npm run ${scriptName}`),
    `test:auth runs ${scriptName}`
  );
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
