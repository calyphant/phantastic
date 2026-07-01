import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/notifications.md");
const api = read("src/lib/api/platform/notifications.ts");
const types = read("src/lib/api/types.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include ${needle}`);
}

// Docs: Route exists
assertIncludes(docs, "## PATCH /{notification_id}/restore", "docs route heading");
assertIncludes(docs, "archived notification", "docs description");

// Docs: Path params
assertIncludes(docs, "`notification_id`", "docs notification_id param");
assertIncludes(docs, "UUID", "docs UUID type");

// Docs: Request
assertIncludes(docs, "No body", "docs no body");

// Docs: Response shape
assertIncludes(docs, '"restored":', "docs restored field");
assertIncludes(docs, "restored", "docs restored true");

// Docs: Status codes
assertIncludes(docs, "`200`", "docs 200");
assertIncludes(docs, "`401`", "docs 401");
assertIncludes(docs, "`404`", "docs 404");
assertIncludes(docs, "`HTTP_ERROR`", "docs HTTP_ERROR code");

// Docs: Backend behavior
assertIncludes(docs, "deleted_at", "docs deleted_at clear");
assertIncludes(docs, "archived", "docs archived filter");
assertIncludes(docs, "404", "docs 404 not archived");

// Docs: Migration note
assertIncludes(docs, "404 for notifications that are not currently archived", "docs restore 404");

// Types: NotificationRestoreResponse
assertIncludes(types, "export interface NotificationRestoreResponse", "types NotificationRestoreResponse");
assertIncludes(types, "restored: true", "types restored true");

// API: restore method
assertIncludes(api, "restore(", "api restore method");
assertIncludes(api, "/restore", "api restore path");
assertIncludes(api, "method:", "api method");
assertIncludes(api, '"PATCH"', "api PATCH method");
assertIncludes(api, "authed<NotificationRestoreResponse>", "api authed call");

// API: notificationId param
assertIncludes(api, "notificationId: string", "api notificationId param");

console.log("Notifications restore contract is aligned.");