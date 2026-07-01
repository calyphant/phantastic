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
assertIncludes(docs, "## PATCH /{notification_id}/read", "docs route heading");
assertIncludes(docs, "Mark a single notification as read", "docs description");

// Docs: Path params
assertIncludes(docs, "`notification_id`", "docs notification_id param");
assertIncludes(docs, "UUID", "docs UUID type");

// Docs: Request
assertIncludes(docs, "No body", "docs no body");

// Docs: Response shape
assertIncludes(docs, '"read":', "docs read field");
assertIncludes(docs, "read", "docs read true");

// Docs: Status codes
assertIncludes(docs, "`200`", "docs 200");
assertIncludes(docs, "`401`", "docs 401");
assertIncludes(docs, "`404`", "docs 404");
assertIncludes(docs, "`HTTP_ERROR`", "docs HTTP_ERROR code");

// Docs: Backend behavior
assertIncludes(docs, "user_id", "docs user_id filter");
assertIncludes(docs, "Idempotent", "docs idempotent");

// Types: NotificationReadResponse
assertIncludes(types, "export interface NotificationReadResponse", "types NotificationReadResponse");
assertIncludes(types, "read: true", "types read true");

// API: markRead method
assertIncludes(api, "markRead(", "api markRead method");
assertIncludes(api, "/read", "api read path");
assertIncludes(api, "method:", "api method");
assertIncludes(api, '"PATCH"', "api PATCH method");
assertIncludes(api, "authed<NotificationReadResponse>", "api authed call");

// API: notificationId param
assertIncludes(api, "notificationId: string", "api notificationId param");

console.log("Notifications markRead contract is aligned.");