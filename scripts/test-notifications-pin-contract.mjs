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
assertIncludes(docs, "## PATCH /{notification_id}/pin", "docs route heading");
assertIncludes(docs, "Toggle the pinned state", "docs description");

// Docs: Request body
assertIncludes(docs, '"pin_state":', "docs pin_state field");
assertIncludes(docs, "boolean", "docs pin_state boolean");
assertIncludes(docs, "true", "docs true");
assertIncludes(docs, "false", "docs false");

// Docs: Response shape
assertIncludes(docs, '"is_pinned":', "docs is_pinned field");

// Docs: Status codes
assertIncludes(docs, "`200`", "docs 200");
assertIncludes(docs, "`401`", "docs 401");
assertIncludes(docs, "`404`", "docs 404");
assertIncludes(docs, "`422`", "docs 422");

// Docs: Backend behavior
assertIncludes(docs, "user_id", "docs user_id filter");
assertIncludes(docs, "Idempotent", "docs idempotent");

// Docs: Migration note
assertIncludes(docs, "pin_state", "docs pin_state migration");
assertIncludes(docs, "JSON request body", "docs JSON body");

// Types: NotificationPinRequest
assertIncludes(types, "export interface NotificationPinRequest", "types NotificationPinRequest");
assertIncludes(types, "pin_state: boolean", "types pin_state");

// Types: NotificationPinResponse
assertIncludes(types, "export interface NotificationPinResponse", "types NotificationPinResponse");
assertIncludes(types, "is_pinned: boolean", "types is_pinned");

// API: setPin method
assertIncludes(api, "setPin(", "api setPin method");
assertIncludes(api, "/pin", "api pin path");
assertIncludes(api, "method:", "api method");
assertIncludes(api, '"PATCH"', "api PATCH method");
assertIncludes(api, "body", "api body param");
assertIncludes(api, "authed<NotificationPinResponse>", "api authed call");

// API: pin wrapper
assertIncludes(api, "pin(", "api pin method");
assertIncludes(api, "pinState", "api pinState param");
assertIncludes(api, "{ pin_state: pinState }", "api sets pin_state");

console.log("Notifications pin contract is aligned.");