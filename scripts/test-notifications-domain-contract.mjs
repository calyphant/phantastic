import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const notificationsApi = readFileSync("src/lib/api/platform/notifications.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Notifications API surface. This
// checks the implementation's internal consistency and wiring -- it does not
// reference src/docs/api/notifications.md on purpose: the doc is a fragile,
// hand-maintained artifact and must not be the source of truth for whether
// the code itself is correct.

// Public network-calling route methods (the "pin" method is a thin
// convenience wrapper over setPin() and is covered by its own per-route
// contract test).
const routeMethods = [
  "list",
  "getUnreadCount",
  "markRead",
  "setPin",
  "archive",
  "restore",
  "hardDelete",
  "emptyTrash",
  "markAllRead",
  "markUnread",
];

const wrapperMethods = ["pin"];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = notificationsApi.match(new RegExp(`\\n {2}${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `NotificationsApi#${name} is defined exactly once`);
}

// 2. Every wrapper method actually exists on the class, exactly once.
for (const name of wrapperMethods) {
  const occurrences = notificationsApi.match(new RegExp(`\\n {2}${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `NotificationsApi#${name} is defined exactly once`);
}

// 3. No public methods exist beyond the routes + wrapper this contract knows
// about -- catches a silent addition that never got a route-level test
// written for it.
const declaredPublicMethods = [
  ...notificationsApi.matchAll(/\n {2}([a-zA-Z][a-zA-Z0-9]*)\(/g),
].map(([, name]) => name).filter((name) => name !== "authed" && name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...routeMethods, ...wrapperMethods].sort(),
  "NotificationsApi's public method set must match the domain contract's known route/wrapper list " +
    "(add a new route contract test when adding a method here)"
);

// 4. Every route method delegates through the shared `authed` helper -- this
// is what guarantees the /notifications base path, bearer auth wiring, and
// consistent error handling apply uniformly across the domain.
for (const name of routeMethods) {
  const body = matchMethodBlock(notificationsApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /this\.authed(?:<[^>]*>)?\(/, `${name} routes through authed()`);
}

// 5. The wrapper method does NOT call authed() or client.request() directly
// -- it must forward through the route method it wraps, so the route's
// wiring (path, verb, status handling) is defined in exactly one place.
for (const name of wrapperMethods) {
  const body = matchMethodBlock(notificationsApi, new RegExp(`\\n {2}${name}\\(`));
  assert.doesNotMatch(body, /this\.authed/, `${name} is a wrapper and must not call authed() directly`);
  assert.doesNotMatch(body, /this\.client\.request/, `${name} is a wrapper and must not call client.request() directly`);
}

// 6. The shared authed() helper enforces the domain-wide invariants: fixed
// base path, unconditional bearer auth, and a caller-supplied expected
// status list (defaulting to whatever the call site passes, since every
// route in this domain calls it explicitly per-method rather than relying
// on a class-wide default).
const authed = matchMethodBlock(notificationsApi, /\n {2}private authed<T>\(/);
assert.match(notificationsApi, /const NOTIFICATIONS_BASE = "\/notifications";/, "NOTIFICATIONS_BASE is declared as /notifications");
assert.match(authed, /method: "GET" \| "PATCH" \| "DELETE"/, "authed() enumerates its allowed verbs");
assert.match(authed, /auth: true/, "authed() always sets auth: true (every route in this domain requires a bearer token)");
assert.match(
  authed,
  /return this\.client\.request<T>\(`\$\{NOTIFICATIONS_BASE\}\$\{path\}`/,
  "authed() always targets the /notifications base path"
);

// 7. Every path-building call encodes its dynamic segments -- guards against
// a regression that would let a raw notification id break out of the URL
// path.
// Scoped to the route methods only -- the shared authed()/query() plumbing
// interpolates its own already-safe internal variables (NOTIFICATIONS_BASE,
// path, value) and is not itself a place where a raw caller-supplied id
// could leak unescaped into a URL.
const routeMethodBodies = routeMethods.map((name) =>
  matchMethodBlock(notificationsApi, new RegExp(`\\n {2}${name}\\(`))
);
const pathBuilders = routeMethodBodies.flatMap((body) => [
  ...body.matchAll(/`[^`]*\$\{[^}]+\}[^`]*`/g),
]);
assert.ok(pathBuilders.length >= 4, "sanity: found path templates with interpolated segments");
for (const [template] of pathBuilders) {
  // `${query(...)}` is the shared query-string helper, not a caller-supplied path segment.
  if (!template.replace(/\$\{query\([^}]*\)\}/g, "").includes("${")) continue;
  assert.match(
    template,
    /encodeURIComponent\(/,
    `interpolated path template encodes its dynamic segment: ${template}`
  );
}

// 8. No route hand-rolls a query string outside the shared query() helper --
// the only place allowed to build "?key=value" is query() itself.
for (const name of routeMethods) {
  const body = matchMethodBlock(notificationsApi, new RegExp(`\\n {2}${name}\\(`));
  const rawQuestionMark = body.match(/`[^`]*\?[^$][^`]*`/);
  assert.equal(rawQuestionMark, null, `${name} does not hand-roll a query string outside query()`);
}
const queryFn = matchMethodBlock(notificationsApi, /\nfunction query\(/);
assert.match(queryFn, /new URLSearchParams\(\)/, "query() builds via URLSearchParams");
assert.match(queryFn, /!== undefined/, "query() skips undefined values so unset params are omitted");

// 9. Mutating routes (PATCH/DELETE) declare their verb explicitly; the one
// read route (GET) never overrides the default. Catches a copy-paste where a
// write route keeps a read route's verb, or vice versa.
const readRoutes = ["list", "getUnreadCount"];
const writeRoutes = [
  "markRead",
  "markUnread",
  "markAllRead",
  "setPin",
  "archive",
  "restore",
  "hardDelete",
  "emptyTrash",
];
assert.deepEqual(
  [...readRoutes, ...writeRoutes].sort(),
  [...routeMethods].sort(),
  "read/write route partition covers every known route exactly once"
);
for (const name of readRoutes) {
  const body = matchMethodBlock(notificationsApi, new RegExp(`\\n {2}${name}\\(`));
  assert.doesNotMatch(body, /"(PATCH|DELETE)"/, `${name} is a read route and must not declare a mutating verb`);
}
for (const name of writeRoutes) {
  const body = matchMethodBlock(notificationsApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /"(PATCH|DELETE)"/, `${name} is a write route and must declare its verb explicitly`);
}

// 10. Exactly one route (hardDelete) returns a bare 204 with no body, and it
// alone declares a non-default [204] success status -- every other route
// returns a 200 JSON body and relies on the implicit default.
const nonDefaultStatusRoutes = routeMethods.filter((name) => {
  const body = matchMethodBlock(notificationsApi, new RegExp(`\\n {2}${name}\\(`));
  return /\[\s*(?:201|202|204)\s*\]/.test(body);
});
assert.deepEqual(
  nonDefaultStatusRoutes,
  ["hardDelete"],
  "hardDelete is the only route declaring a non-default success status (204); " +
    "every other route must rely on authed()'s default [200]"
);

// 11. archive and restore/markRead return small literal-shaped JSON bodies,
// not void -- catches a regression where hardDelete's 204/void handling
// leaks into a route that actually returns a body.
for (const name of ["markRead", "setPin", "archive", "restore"]) {
  const body = matchMethodBlock(notificationsApi, new RegExp(`\\n {2}${name}\\(`));
  assert.doesNotMatch(body, /<void>/, `${name} returns a JSON body and must not be typed as authed<void>`);
}
const hardDeleteBody = matchMethodBlock(notificationsApi, /\n {2}hardDelete\(/);
assert.match(hardDeleteBody, /NotificationHardDeleteResponse/, "hardDelete is typed with NotificationHardDeleteResponse (void)");

// 12. NotificationsApi is actually wired into the shared API surface, not
// orphaned.
assert.match(index, /import \{ NotificationsApi \} from "\.\/platform\/notifications";/);
assert.match(index, /notifications: NotificationsApi;/);
assert.match(index, /notifications: new NotificationsApi\(client\)/);
assert.match(index, /\n\s+NotificationsApi,/);

// 13. Every request/response type referenced from notifications.ts is
// actually declared in types.ts -- catches typos and dead imports going
// stale in either direction.
const importBlock = matchBlock(notificationsApi, /^import type \{\n {2}ApiResult,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}([A-Za-z]+),?$/gm)]
  .map(([, name]) => name)
  .filter((name) => name !== "ApiResult" && name !== "ApiClient");
assert.ok(importedTypeNames.length >= 7, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by notifications.ts is declared in types.ts`);
}

// 14. PlatformNotification's `kind` field is typed against the domain's
// known notification kinds (not a bare string), so consumers get
// autocomplete/type-safety for the icon/color-mapping use case -- while
// still tolerating server-introduced kinds via the open string fallback.
const notificationKindUnion = matchDeclaration(types, /export type NotificationKind =/);
assert.match(notificationKindUnion, /\(string & \{\}\)/, "NotificationKind keeps an open string fallback for forward-compatibility with new backend event kinds");
const platformNotificationInterface = matchBlock(types, /export interface PlatformNotification \{/);
assert.match(platformNotificationInterface, /kind: NotificationKind;/, "PlatformNotification.kind is typed as NotificationKind, not a bare string");

// 15. The NotificationKind union has no duplicate literal entries -- catches
// a copy-paste when the Event Matrix grows.
const kindLiterals = [...notificationKindUnion.matchAll(/"([a-zA-Z_]+)"/g)].map(([, v]) => v);
assert.equal(kindLiterals.length, new Set(kindLiterals).size, "NotificationKind has no duplicate literal members");
assert.ok(kindLiterals.length >= 30, "sanity: NotificationKind covers a substantial number of event kinds");

// 16. Response-shape types stay internally consistent with what each route
// declares as its return type -- catches a route claiming a type that was
// renamed or never declared.
const responseTypeNames = [
  "NotificationUnreadCountResponse",
  "NotificationReadResponse",
  "NotificationPinRequest",
  "NotificationPinResponse",
  "NotificationArchiveResponse",
  "NotificationRestoreResponse",
  "NotificationHardDeleteResponse",
];
for (const typeName of responseTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} is declared in types.ts`);
  assert.match(notificationsApi, new RegExp(typeName), `${typeName} is actually referenced by notifications.ts`);
}

// 17. Package.json wires up a script for every route plus the wrapper and
// domain script, and the aggregate test:notifications script runs all of
// them.
// Covered by behaviour tests in src/lib/api/route-paths.test.ts (verb, path, query and body through a
// fake fetch) instead of a source-matching script of their own.
const routeTestMethods = ["markUnread", "markAllRead", "emptyTrash"];
for (const name of [...routeMethods, ...wrapperMethods].filter((n) => !routeTestMethods.includes(n))) {
  const slug = `notifications-${kebab(name)}`;
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:notifications"].includes(`npm run test:${slug}`),
    `test:notifications runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:notifications-domain"], "package.json registers test:notifications-domain");
assert.ok(
  packageJson.scripts["test:notifications"].includes("npm run test:notifications-domain"),
  "test:notifications runs test:notifications-domain"
);
assert.ok(
  packageJson.scripts.test.includes("npm run test:notifications"),
  "top-level test script runs test:notifications"
);

function kebab(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  return readBalancedBlock(source, start, open);
}

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
}

function findMatchingParen(source, openParenIndex) {
  let depth = 0;
  for (let index = openParenIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(" || char === "{" || char === "[") depth += 1;
    if (char === ")" || char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  assert.fail("Unbalanced parens");
}

function readBalancedBlock(source, start, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail("Missing closing brace");
}
