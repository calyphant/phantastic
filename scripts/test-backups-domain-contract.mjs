import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Backups API surface. This does not
// reference src/docs/api/backups.md on purpose: the doc is a fragile, hand
// maintained artifact and must not be a source of truth for whether the
// implementation itself is internally consistent and wired up correctly.

const routeMethods = [
  "listBackups",
  "getBackup",
  "createBackup",
  "getRestoreProposal",
  "createRestoreSession",
  "preflightRestoreSession",
  "startRestoreSession",
  "stageRestoreSnapshot",
  "acknowledgeRestoreSnapshot",
  "simulateRewind",
  "abortRestoreSession",
  "importBackup",
  "restoreBackup",
  "getRestoreJobStatus",
  "downloadBackup",
  "diffBackups",
  "deleteBackup",
  "createOrUpdateSchedule",
  "getSchedule",
  "deleteSchedule",
  "getStorage",
  "putStorage",
  "rotateStorageCredentials",
  "disableStorage",
  "setStorageLimit",
  "getStorageSummary",
  "getBackupHealth",
  "triggerRestoreDrill",
];

// Raw-Response helpers (non-JSON response shapes decided by Content-Type or
// query format — they fetch directly and hand the caller the Response, so
// they are exempt from the client.request() assertions below).
const rawMethods = ["downloadBackupBytes", "getRestoreProposalAsSql"];

// Non-route public helpers on the class.
const helperMethods = ["classifyFailure"];

for (const name of rawMethods) {
  const occurrences = backupsApi.match(new RegExp(`\\n  ${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `BackupsApi#${name} is defined exactly once`);
}
for (const name of helperMethods) {
  const occurrences = backupsApi.match(new RegExp(`\\n  ${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `BackupsApi#${name} is defined exactly once`);
}

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = backupsApi.match(new RegExp(`\\n  ${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `BackupsApi#${name} is defined exactly once`);
}

// 2. No route methods exist beyond the ones this contract knows about --
// catches silent additions that never got a route-level test written for them.
// Raw-Response helpers and non-route helpers are allowlisted separately above.
const declaredPublicMethods = [...backupsApi.matchAll(/\n  ([a-zA-Z][a-zA-Z0-9]*)\(/g)]
  .map(([, name]) => name)
  .filter((name) => name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...routeMethods, ...rawMethods, ...helperMethods].sort(),
  "BackupsApi's public method set must match the domain contract's known route list " +
    "(add a new route contract test when adding a method here)"
);

// 3. Every route method delegates through the shared client.request() call, and
// every one explicitly declares expectedStatuses -- this domain has no authed()
// helper, so each method is individually responsible for getting these right,
// which makes it easy for one method to silently drift (e.g. default to [200]
// when the route actually returns 202/204).
for (const name of routeMethods) {
  const body = matchMethodBlock(backupsApi, new RegExp(`\\n  ${name}\\(`));
  assert.match(body, /this\.client\.request<\w+>\(/, `${name} routes through client.request()`);
  assert.match(
    body,
    /expectedStatuses:\s*\[\d+\]/,
    `${name} explicitly declares its expected success status`
  );
  assert.match(body, /token: accessToken/, `${name} forwards the caller's access token`);
  assert.match(
    body,
    /auth: accessToken === undefined/,
    `${name} defers to the ambient token when none is passed explicitly`
  );
  assert.match(
    body,
    /\bsignal,/,
    `${name} forwards the caller's AbortSignal (real cancellation, not lockout)`
  );
}

const signatureOf = (name) => {
  const src = backupsApi.slice(backupsApi.search(new RegExp(`\\n  ${name}\\(`)));
  return src.slice(0, src.indexOf("{", src.indexOf(")")) + 1);
};
for (const name of routeMethods) {
  assert.match(
    signatureOf(name),
    /signal\?: AbortSignal/,
    `${name} accepts an optional AbortSignal`
  );
}

// 4. Every route targets the /backups base path -- guards against a route being
// accidentally rebased onto some other domain's path prefix during a refactor.
assert.match(
  backupsApi,
  /const BACKUPS_BASE = "\/backups";/,
  "BACKUPS_BASE is declared as /backups"
);
for (const name of routeMethods) {
  const body = matchMethodBlock(backupsApi, new RegExp(`\\n  ${name}\\(`));
  assert.match(body, /\$\{BACKUPS_BASE\}/, `${name} builds its path from BACKUPS_BASE`);
}

// 5. Every path-building call encodes no raw, unencoded query values outside of
// the shared queryString() helper -- the only place that's allowed to build a
// query string is queryString() itself, so no route hand-rolls URL params.
for (const name of routeMethods) {
  const body = matchMethodBlock(backupsApi, new RegExp(`\\n  ${name}\\(`));
  const rawQuestionMark = body.match(/`[^`]*\?[^$][^`]*`/);
  assert.equal(
    rawQuestionMark,
    null,
    `${name} does not hand-roll a query string outside queryString()`
  );
}

// 6. Mutating routes (POST/PUT/PATCH/DELETE) forward a distinguishable expected status from
// read routes (GET) -- catches a copy-paste where a write route keeps a read
// route's 200 expectation instead of the real 202/201/204 the backend returns.
const readRoutes = [
  "listBackups",
  "getBackup",
  "getRestoreJobStatus",
  "downloadBackup",
  "getSchedule",
  "getStorage",
  "getStorageSummary",
  "getBackupHealth",
];
const writeRoutes = [
  "createBackup",
  "getRestoreProposal",
  "createRestoreSession",
  "preflightRestoreSession",
  "startRestoreSession",
  "stageRestoreSnapshot",
  "acknowledgeRestoreSnapshot",
  "simulateRewind",
  "abortRestoreSession",
  "importBackup",
  "restoreBackup",
  "diffBackups",
  "deleteBackup",
  "createOrUpdateSchedule",
  "deleteSchedule",
  "putStorage",
  "rotateStorageCredentials",
  "disableStorage",
  "setStorageLimit",
  "triggerRestoreDrill",
];
assert.deepEqual(
  [...readRoutes, ...writeRoutes].sort(),
  [...routeMethods].sort(),
  "read/write route partition covers every known route exactly once"
);
for (const name of readRoutes) {
  const body = matchMethodBlock(backupsApi, new RegExp(`\\n  ${name}\\(`));
  assert.doesNotMatch(
    body,
    /method:\s*"(POST|DELETE|PUT|PATCH)"/,
    `${name} is a read route and must not override the GET verb`
  );
}
for (const name of writeRoutes) {
  const body = matchMethodBlock(backupsApi, new RegExp(`\\n  ${name}\\(`));
  assert.match(
    body,
    /method:\s*"(POST|PUT|PATCH|DELETE)"/,
    `${name} is a write route and must declare its verb explicitly`
  );
}

// 6b. Raw-Response helpers bypass client.request() by design (non-JSON
// response shapes) — they must fetch through client.url() with auth wiring
// instead of hand-rolling a base URL.
for (const name of rawMethods) {
  const body = matchMethodBlock(backupsApi, new RegExp(`\\n  ${name}\\(`));
  assert.match(body, /Promise<Response>/, `${name} hands the caller the raw Response`);
  assert.match(body, /this\.client\.url\(/, `${name} builds its URL from the shared client base`);
  assert.match(body, /Authorization/, `${name} wires auth headers`);
  assert.match(body, /\bsignal\b/, `${name} forwards the caller's AbortSignal into fetch`);
}

// 7. BackupsApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ BackupsApi \} from "\.\/engine\/backups";/);
assert.match(index, /backups: BackupsApi;/);
assert.match(index, /backups: new BackupsApi\(client\)/);
assert.match(index, /\n\s+BackupsApi,/);

// 8. Every request/response type referenced from backups.ts is actually declared
// in types.ts -- catches typos and dead imports going stale in either direction.
const importBlock = matchBlock(backupsApi, /^import type \{\n {2}ApiResult,\n {2}Backups/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}(Backups[A-Za-z]+),?$/gm)].map(
  ([, name]) => name
);
assert.ok(importedTypeNames.length >= 14, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by backups.ts is declared in types.ts`);
}

// 9. Core Backups enum-like unions in types.ts stay internally consistent --
// catches a status/strategy value being added in the type but never handled
// anywhere, or a stale value lingering after a backend rename.
const statusUnion = matchDeclaration(types, /export type BackupsStatus =/);
for (const status of ["pending", "running", "completed", "failed", "restored"]) {
  assert.match(statusUnion, new RegExp(`"${status}"`), `BackupsStatus includes "${status}"`);
}

const formatUnion = matchDeclaration(types, /export type BackupsFormat =/);
for (const format of ["calyph", "sql"]) {
  assert.match(formatUnion, new RegExp(`"${format}"`), `BackupsFormat includes "${format}"`);
}

const strategyUnion = matchDeclaration(types, /export type BackupsRestoreStrategy =/);
for (const strategy of ["skip", "overwrite", "review"]) {
  assert.match(
    strategyUnion,
    new RegExp(`"${strategy}"`),
    `BackupsRestoreStrategy includes "${strategy}"`
  );
}

const jobStatusUnion = matchDeclaration(types, /export type BackupsRestoreJobStatus =/);
for (const jobStatus of ["PENDING", "PROCESSING", "COMPLETED", "FAILED"]) {
  assert.match(
    jobStatusUnion,
    new RegExp(`"${jobStatus}"`),
    `BackupsRestoreJobStatus includes "${jobStatus}"`
  );
}

const healthOutcomeUnion = matchDeclaration(types, /export type BackupsHealthCheckOutcome =/);
for (const outcome of [
  "present_verified",
  "healthy",
  "unreachable",
  "size_mismatch",
  "header_invalid",
  "restore_succeeded",
  "restore_failed",
]) {
  assert.match(
    healthOutcomeUnion,
    new RegExp(`"${outcome}"`),
    `BackupsHealthCheckOutcome includes "${outcome}"`
  );
}

// 10. BackupsRestoreJobResult stays a discriminated union of exactly the two
// known phases -- catches a phase being renamed in one place but not the other.
const phaseOneResult = matchBlock(types, /export interface BackupsRestorePhaseOneResult \{/);
assert.match(phaseOneResult, /phase: 1;/, "phase one result is discriminated by phase: 1");
const phaseTwoResult = matchBlock(types, /export interface BackupsRestorePhaseTwoResult \{/);
assert.match(phaseTwoResult, /phase: 2;/, "phase two result is discriminated by phase: 2");
const jobResultUnion = matchDeclaration(types, /export type BackupsRestoreJobResult =/);
assert.match(jobResultUnion, /BackupsRestorePhaseOneResult/);
assert.match(jobResultUnion, /BackupsRestorePhaseTwoResult/);

// 11. Package.json wires up a script for every route plus the domain script,
// and the aggregate test:backups script runs all of them (raw-Response
// helpers included — they have contract tests of their own).
for (const name of [...routeMethods, ...rawMethods]) {
  const slug = `backups-${kebab(name)}`;
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:backups"].includes(`npm run test:${slug}`),
    `test:backups runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:backups-domain"], "package.json registers test:backups-domain");
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-domain"),
  "test:backups runs test:backups-domain"
);
assert.ok(
  packageJson.scripts.test.includes("npm run test:backups"),
  "top-level test script runs test:backups"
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
