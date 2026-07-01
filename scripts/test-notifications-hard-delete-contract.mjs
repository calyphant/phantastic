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
assertIncludes(docs, "## DELETE /{notification_id}/hard", "docs route heading");
assertIncludes(docs, "Permanently delete", "docs description");

// Docs: Path params
assertIncludes(docs, "`notification_id`", "docs notification_id param");
assertIncludes(docs, "UUID", "docs UUID type");

// Docs: Request
assertIncludes(docs, "No body", "docs no body");

// Docs: Response shape
assertIncludes(docs, "`204 No Content`", "docs 204");
assertIncludes(docs, "No response body", "docs no body");

// Docs: Status codes
assertIncludes(docs, "`204`", "docs 204");
assertIncludes(docs, "`401`", "docs 401");
assertIncludes(docs, "`404`", "docs 404");
assertIncludes(docs, "`HTTP_ERROR`", "docs HTTP_ERROR code");

// Docs: Backend behavior
assertIncludes(docs, "Permanently deletes", "docs permanent delete");
assertIncludes(docs, "archived", "docs archived filter");
assertIncludes(docs, "404 for active notifications", "docs hard delete 404");

// Docs: Frontend behavior
assertIncludes(docs, "confirmation dialog", "docs confirmation");
assertIncludes(docs, "cannot be undone", "docs non-recoverable");

// Types: NotificationHardDeleteResponse
assertIncludes(types, "export type NotificationHardDeleteResponse = void", "types NotificationHardDeleteResponse");

// API: hardDelete method
assertIncludes(api, "hardDelete(", "api hardDelete method");
assertIncludes(api, "/hard", "api hard path");
assertIncludes(api, "method:", "api method");
assertIncludes(api, '"DELETE"', "api DELETE method");
assertIncludes(api, "[204]", "api expectedStatuses 204");

// API: notificationId param
assertIncludes(api, "notificationId: string", "api notificationId param");

console.log("Notifications hardDelete contract is aligned.");