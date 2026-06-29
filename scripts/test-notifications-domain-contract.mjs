import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const notificationsDoc = readFileSync("src/docs/api/notifications.md", "utf8");
const notificationsApi = readFileSync("src/lib/api/platform/notifications.ts", "utf8");
const apiTypes = readFileSync("src/lib/api/types.ts", "utf8");
const apiIndex = readFileSync("src/lib/api/index.ts", "utf8");
const apiErrors = readFileSync("src/lib/api/errors.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeContracts = [
  ["GET /", "list", "NotificationListParams", "PlatformNotification[]"],
  ["GET /unread-count", "getUnreadCount", "NotificationUnreadCountResponse"],
  ["PATCH /{notification_id}/read", "markRead", "NotificationReadResponse"],
  ["PATCH /{notification_id}/pin", "setPin", "NotificationPinRequest", "NotificationPinResponse"],
  ["DELETE /{notification_id}", "archive", "NotificationArchiveResponse"],
  ["PATCH /{notification_id}/restore", "restore", "NotificationRestoreResponse"],
  ["DELETE /{notification_id}/hard", "hardDelete", "NotificationHardDeleteResponse"],
];

const documentedRoutes = [...notificationsDoc.matchAll(/^##\s+([A-Z]+\s+[^\n]+)/gm)].map(([, route]) => route);
assert.deepEqual(documentedRoutes, routeContracts.map(([route]) => route));

for (const [route, method, ...symbols] of routeContracts) {
  assert.match(notificationsDoc, new RegExp(`^## ${escapeRegExp(route)}$`, "m"));
  assert.match(notificationsApi, new RegExp(`\\n  ${method}\\(`));
  for (const symbol of symbols) assert.ok((notificationsApi + apiTypes).includes(symbol), `${symbol} is wired`);
}

for (const symbol of [
  "NotificationErrorCode",
  "NotificationErrorEnvelope",
  "NotificationValidationError",
  "NotificationListParams",
  "PlatformNotification",
  "NotificationUnreadCountResponse",
  "NotificationPinRequest",
]) {
  assert.match(apiTypes, new RegExp(`export (type|interface) ${escapeRegExp(symbol)}\\b`));
}

for (const code of ["HTTP_ERROR", "VALIDATION_ERROR", "INTERNAL_ERROR"]) {
  assert.match(apiTypes, new RegExp(`"${code}"`));
}

assert.match(notificationsApi, /pin_state: pinState/);
assert.match(notificationsApi, /\[204\]/);
assert.match(apiIndex, /notifications: NotificationsApi;/);
assert.match(apiIndex, /notifications: new NotificationsApi\(client\)/);
assert.match(apiIndex, /NotificationsApi/);
assert.match(apiErrors, /request_id/);
assert.equal(packageJson.scripts["test:notifications-domain"], "node scripts/test-notifications-domain-contract.mjs");
assert.ok(packageJson.scripts.test.includes("test:notifications-domain"));

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
