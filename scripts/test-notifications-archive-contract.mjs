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
assertIncludes(docs, "## DELETE /{notification_id}", "docs route heading");
assertIncludes(docs, "soft-deleted", "docs soft-delete");

// Docs: Path params
assertIncludes(docs, "`notification_id`", "docs notification_id param");
assertIncludes(docs, "UUID", "docs UUID type");

// Docs: Request
assertIncludes(docs, "No body", "docs no body");

// Docs: Response shape
assertIncludes(docs, '"archived":', "docs archived field");
assertIncludes(docs, "archived", "docs archived true");

// Docs: Status codes
assertIncludes(docs, "`200`", "docs 200");
assertIncludes(docs, "`401`", "docs 401");
assertIncludes(docs, "`404`", "docs 404");

// Docs: Backend behavior
assertIncludes(docs, "user_id", "docs user_id filter");
assertIncludes(docs, "deleted_at", "docs deleted_at");
assertIncludes(docs, "soft-deleted", "docs soft-delete");

// Types: NotificationArchiveResponse
assertIncludes(types, "export interface NotificationArchiveResponse", "types NotificationArchiveResponse");
assertIncludes(types, "archived: true", "types archived true");

// API: archive method
assertIncludes(api, "archive(", "api archive method");
assertIncludes(api, "method:", "api method");
assertIncludes(api, '"DELETE"', "api DELETE method");
assertIncludes(api, "authed<NotificationArchiveResponse>", "api authed call");

// API: notificationId param
assertIncludes(api, "notificationId: string", "api notificationId param");

console.log("Notifications archive contract is aligned.");