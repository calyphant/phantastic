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
assertIncludes(docs, "## GET /unread-count", "docs route heading");
assertIncludes(docs, "Return the count of unread", "docs description");

// Docs: Response shape
assertIncludes(docs, '"unread":', "docs unread field");

// Types: NotificationUnreadCountResponse
assertIncludes(types, "export interface NotificationUnreadCountResponse", "types NotificationUnreadCountResponse");
assertIncludes(types, "unread: number", "types unread");

// API: getUnreadCount method
assertIncludes(api, "getUnreadCount(", "api getUnreadCount method");
assertIncludes(api, "/unread-count", "api unread-count path");
assertIncludes(api, "method:", "api method");
assertIncludes(api, '"GET"', "api GET method");
assertIncludes(api, "authed<NotificationUnreadCountResponse>", "api authed call");

console.log("Notifications unread-count contract is aligned.");