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
assertIncludes(docs, "## GET /", "docs route heading");
assertIncludes(docs, "List the authenticated user's notifications", "docs description");

// Docs: Query params
assertIncludes(docs, "unread_only", "docs unread_only param");
assertIncludes(docs, "include_deleted", "docs include_deleted param");
assertIncludes(docs, "limit", "docs limit param");
assertIncludes(docs, "offset", "docs offset param");

// Docs: Constraints
assertIncludes(docs, "`1–200`", "docs limit 1-200");
assertIncludes(docs, "`>= 0`", "docs offset >= 0");

// Docs: Response shape
assertIncludes(docs, '"id":', "docs id field");
assertIncludes(docs, '"kind":', "docs kind field");
assertIncludes(docs, '"title":', "docs title field");
assertIncludes(docs, '"body":', "docs body field");
assertIncludes(docs, '"action_url":', "docs action_url field");
assertIncludes(docs, '"read":', "docs read field");
assertIncludes(docs, '"is_pinned":', "docs is_pinned field");
assertIncludes(docs, '"created_at":', "docs created_at field");
assertIncludes(docs, '"deleted_at":', "docs deleted_at field");

// Docs: Status codes
assertIncludes(docs, "`200`", "docs 200");
assertIncludes(docs, "`401`", "docs 401");
assertIncludes(docs, "`422`", "docs 422");

// Types: NotificationListParams
assertIncludes(types, "export interface NotificationListParams", "types NotificationListParams");
assertIncludes(types, "unread_only?: boolean", "types unread_only");
assertIncludes(types, "include_deleted?: boolean", "types include_deleted");
assertIncludes(types, "limit?: number", "types limit");
assertIncludes(types, "offset?: number", "types offset");

// Types: PlatformNotification
assertIncludes(types, "export interface PlatformNotification", "types PlatformNotification");
assertIncludes(types, "id: string", "types id");
assertIncludes(types, "kind: string", "types kind");
assertIncludes(types, "title: string", "types title");
assertIncludes(types, "body: string | null", "types body");
assertIncludes(types, "action_url: string | null", "types action_url");
assertIncludes(types, "read: boolean", "types read");
assertIncludes(types, "is_pinned: boolean", "types is_pinned");
assertIncludes(types, "created_at: string", "types created_at");
assertIncludes(types, "deleted_at: string | null", "types deleted_at");

// API: list method
assertIncludes(api, "list(", "api list method");
assertIncludes(api, "NOTIFICATIONS_BASE", "api base path");
assertIncludes(api, "method:", "api method");
assertIncludes(api, '"GET"', "api GET method");
assertIncludes(api, "authed<PlatformNotification[]>", "api authed call");

// API: query params serialization
assertIncludes(api, "unread_only", "api unread_only");
assertIncludes(api, "include_deleted", "api include_deleted");
assertIncludes(api, "limit", "api limit");
assertIncludes(api, "offset", "api offset");

console.log("Notifications list contract is aligned.");