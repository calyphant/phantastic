import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Schema API surface. This checks
// the implementation's internal consistency and wiring -- it does not
// reference src/docs/api/schema-editor.md or src/docs/api/schema-intelligence.md
// on purpose: the docs are fragile, hand-maintained artifacts and must not be
// the source of truth for whether the code itself is correct.

// Public network-calling route methods -- every one of these has its own
// per-route contract test.
const routeMethods = [
  "columnTypes", "indexMethods", "policyCapabilities",
  "snapshot", "tables", "table", "schemaEpochs", "pendingChanges", "projected",
  "projectedTable", "constraints", "constraint", "sequences", "sequence", "enums",
  "policies", "grants", "referencingForeignKeys",
  "createTable", "renameTable", "dropTable",
  "addColumn", "alterColumn", "alterColumnAtomic", "dropColumn",
  "createIndex", "dropIndex", "renameIndex",
  "createForeignKey", "alterForeignKey", "renameForeignKey",
  "createCheckConstraint", "createUniqueConstraint", "createPrimaryKey", "dropConstraint",
  "grant", "revoke",
  "createSequence", "alterSequence", "dropSequence",
  "enableRls", "disableRls", "forceRls", "noForceRls",
  "createPolicy", "alterPolicy", "dropPolicy",
  "createEnum", "addEnumValue", "renameEnumValue", "dropEnumValue", "dropEnum",
  "commentTable", "commentColumn",
  "queueEditorDiff", "editorDiffStatus", "diff", "diffAgainstSql", "diffAgainstCalyph",
  "createDiffMigration", "exportSchema", "exportTable", "createSnapshot", "autoMigrate",
  "historyDiff",
  "schemas",
];
const classifierMethods = ["classifyFailure"];
const privateHelperMethods = ["mutate"];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = schemaApi.match(new RegExp(`\\n {2}${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `SchemaApi#${name} is defined exactly once`);
}
assert.equal(routeMethods.length, 66, "sanity: the domain contract tracks exactly 66 route methods");

// 2. No public methods exist beyond the ones this contract knows about
// (routes + classifier) -- catches a silent addition that never got a
// route-level test written for it. Private helpers are deliberately excluded.
const classBodyEnd = schemaApi.indexOf("\n  private mutate(");
assert.notEqual(classBodyEnd, -1, "sanity: found the private helper marking the end of the public method surface");
const classBody = schemaApi.slice(0, classBodyEnd);
const declaredPublicMethods = [
  ...classBody.matchAll(/\n {2}([a-zA-Z][a-zA-Z0-9]*)\([^)]*\)[^{;]*\{/g),
].map(([, name]) => name).filter((name) => name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
const knownPublicMethods = [...routeMethods, ...classifierMethods];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...knownPublicMethods].sort(),
  "SchemaApi's public method set must match the domain contract's known method list " +
    "(add a new route-level contract test when adding a method here)"
);

// 3. Every route method routes through the shared client, either directly
// (this.client.request<) or via the private mutate() helper, which itself
// routes through this.client.request< -- catches a route bypassing the
// shared client entirely (e.g. a stray raw fetch()).
// columnTypes answers from the static catalogue and sends no request (schema-editor.md).
// exportSchema returns a raw SQL Response, so it routes through fetchWithAuthRetry (its own script checks that).
for (const name of routeMethods.filter((n) => n !== "columnTypes" && n !== "exportSchema")) {
  const body = matchMethodBlock(schemaApi, new RegExp(`\\n {2}${name}\\(`));
  const routesDirectly = /this\.client\.request</.test(body);
  const routesViaHelper = /this\.mutate\(/.test(body);
  assert.ok(routesDirectly || routesViaHelper, `${name} routes through this.client.request or the private mutate() helper`);
}

// 4. Every route targets the /schema base path, either directly via
// SCHEMA_BASE in its own body, or indirectly by calling mutate() (confirmed
// below to build its path from SCHEMA_BASE).
assert.match(schemaApi, /const SCHEMA_BASE = "\/schema";/, "SCHEMA_BASE is declared as /schema");
// columnTypes answers from the static catalogue (schema-editor.md) and has no path.
for (const name of routeMethods.filter((n) => n !== "columnTypes")) {
  const body = matchMethodBlock(schemaApi, new RegExp(`\\n {2}${name}\\(`));
  const usesBaseDirectly = /SCHEMA_BASE/.test(body);
  const usesHelper = /this\.mutate\(/.test(body);
  assert.ok(usesBaseDirectly || usesHelper, `${name} builds its path from SCHEMA_BASE directly or via mutate()`);
}

// 5. The private mutate() helper is pinned to the correct shape -- this is
// the single source of truth every mutate()-routed route method implicitly
// depends on, verified once here rather than duplicated per route.
const mutateBody = matchMethodBlock(schemaApi, /\n {2}private mutate\(/);
assert.match(mutateBody, /`\$\{SCHEMA_BASE\}\/\$\{path\}`/, "mutate() builds its path from SCHEMA_BASE and the given path suffix");
assert.match(mutateBody, /this\.client\.request<SchemaSqlPreviewResponse>/, "mutate() types its response as SchemaSqlPreviewResponse");
assert.match(mutateBody, /token,\s*\n\s*auth:\s*true,/, "mutate() forwards token and sets auth: true");
assert.match(
  mutateBody,
  /method:\s*"POST"\s*\|\s*"PUT"\s*\|\s*"PATCH"\s*\|\s*"DELETE"/,
  "mutate() accepts exactly the four DDL-capable HTTP verbs"
);

// 6. The three catalogue/bootstrap GET routes (columnTypes, indexMethods,
// policyCapabilities) take no connection/path params -- they hit a fixed,
// static path -- unlike every other GET route in this domain which is scoped
// to a connectionId.
const staticCatalogueRoutes = ["columnTypes", "indexMethods", "policyCapabilities"];
for (const name of staticCatalogueRoutes) {
  const body = matchMethodBlock(schemaApi, new RegExp(`\\n {2}${name}\\(`));
  assert.doesNotMatch(body, /connectionId/, `${name} does not take a connectionId (it is a static catalogue route)`);
}

// 7. Every route accepting a table/index/enum/sequence/policy/constraint/
// job name in the URL path encodes it -- catches a raw string interpolation
// that would break on names containing special characters.
const encodedPathParamRoutes = {
  table: "tableName", schemaEpochs: null, projectedTable: "tableName",
  constraint: "constraintName", sequence: "sequenceName", policies: "tableName",
  grants: "tableName", referencingForeignKeys: "tableName",
  renameTable: "tableName", dropTable: "tableName", alterColumnAtomic: "tableName",
  dropIndex: "indexName", renameIndex: "indexName",
  alterForeignKey: "constraintName", renameForeignKey: "constraintName",
  dropConstraint: "constraintName", alterSequence: "sequenceName", dropSequence: "sequenceName",
  enableRls: "tableName", disableRls: "tableName", forceRls: "tableName", noForceRls: "tableName",
  createPolicy: "tableName", alterPolicy: "tableName", dropPolicy: "tableName",
  addEnumValue: "enumName", renameEnumValue: "enumName", dropEnumValue: "enumName",
  dropEnum: "enumName", commentTable: "tableName", commentColumn: "tableName",
  editorDiffStatus: "jobId", exportTable: "tableName",
};
for (const [name, paramName] of Object.entries(encodedPathParamRoutes)) {
  if (!paramName) continue;
  const body = matchMethodBlock(schemaApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(
    body,
    new RegExp(`encodeURIComponent\\(${paramName}\\)`),
    `${name} encodes its ${paramName} path parameter`
  );
}

// 8. queueEditorDiff/editorDiffStatus (the base /schema/diff async job pair)
// use SchemaEditorDiffRequest/SchemaEditorDiffJobResponse, while diff (the
// connection-scoped, synchronous /schema/{id}/diff route) uses the distinct
// SchemaDiffRequest/SchemaDiffResponse pair -- these two diff flows must
// never be conflated onto the same request/response types again.
const queueEditorDiffBody = matchMethodBlock(schemaApi, /\n {2}queueEditorDiff\(/);
const editorDiffStatusBody = matchMethodBlock(schemaApi, /\n {2}editorDiffStatus\(/);
const diffBody = matchMethodBlock(schemaApi, /\n {2}diff\(/);
assert.match(queueEditorDiffBody, /body:\s*SchemaEditorDiffRequest/, "queueEditorDiff takes a SchemaEditorDiffRequest body");
assert.match(queueEditorDiffBody, /SchemaEditorDiffJobResponse/, "queueEditorDiff responds with SchemaEditorDiffJobResponse");
assert.match(queueEditorDiffBody, /`\$\{SCHEMA_BASE\}\/diff`/, "queueEditorDiff targets the base /schema/diff path (no connectionId)");
assert.match(queueEditorDiffBody, /expectedStatuses:\s*\[202\]/, "queueEditorDiff expects a 202 (async job accepted)");
assert.match(editorDiffStatusBody, /SchemaEditorDiffJobResponse/, "editorDiffStatus responds with SchemaEditorDiffJobResponse");
assert.match(diffBody, /body:\s*SchemaDiffRequest/, "diff takes a SchemaDiffRequest body");
assert.match(diffBody, /SchemaDiffResponse/, "diff responds with SchemaDiffResponse");
assert.match(diffBody, /`\$\{SCHEMA_BASE\}\/\$\{connectionId\}\/diff`/, "diff targets the connection-scoped /schema/{connectionId}/diff path");
assert.doesNotMatch(diffBody, /expectedStatuses/, "diff (synchronous) does not declare an async 202 expectedStatuses override");

// 9. exportSchema is the one route in this domain whose response is raw text
// (application/sql), not JSON -- confirm it hands back the raw Response, unlike every
// other GET/read route which is typed to a structured interface.
const exportSchemaBody = matchMethodBlock(schemaApi, /\n {2}exportSchema\(/);
assert.match(exportSchemaBody, /Promise<Response>/, "exportSchema returns the raw Response (application/sql), not a structured JSON interface");

// 10. diffAgainstCalyph is the one route in this domain that sends
// multipart/form-data (a file upload) instead of a JSON body -- confirm it
// builds a FormData body via the formData() helper rather than passing a
// plain object.
const diffAgainstCalyphBody = matchMethodBlock(schemaApi, /\n {2}diffAgainstCalyph\(/);
assert.match(diffAgainstCalyphBody, /body:\s*formData\(params\)/, "diffAgainstCalyph builds its body via the formData() helper");
const formDataFn = matchMethodBlock(schemaApi, /\nfunction formData\(/);
assert.match(formDataFn, /new FormData\(\)/, "formData() constructs a FormData instance");
assert.match(formDataFn, /data\.set\("backup_file", params\.backup_file\)/, "formData() always sets backup_file");

// 11. Every DELETE-verb route that supports the two-phase destructive
// confirmation flow (drop table/column/index/constraint/enum/policy, rls
// disable/no-force) accepts a body that can carry confirmed/confirm_token --
// verified via the request type each route declares, not the doc's prose.
const twoPhaseConfirmationRoutes = {
  dropTable: "SchemaDropTableRequest",
  dropColumn: "SchemaDeleteColumnRequest",
  dropIndex: "SchemaDropIndexRequest",
  dropConstraint: "SchemaDropConstraintRequest",
  dropEnum: "SchemaDropEnumRequest",
  dropPolicy: "SchemaDropPolicyRequest",
};
for (const [name, requestType] of Object.entries(twoPhaseConfirmationRoutes)) {
  const body = matchMethodBlock(schemaApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, new RegExp(requestType), `${name} declares its body as ${requestType}`);
}
// confirmed/confirm_token are declared once on the shared SchemaApplyModeRequest
// base, not redeclared per drop-request interface -- confirm each destructive
// request type actually extends that base (rather than re-checking the two
// fields on each interface individually).
for (const requestType of Object.values(twoPhaseConfirmationRoutes)) {
  const declStart = matchBlock(types, new RegExp(`export interface ${requestType}\\b`));
  assert.match(declStart, /extends SchemaApplyModeRequest/, `${requestType} extends SchemaApplyModeRequest (which carries confirmed/confirm_token)`);
}
const applyModeDecl = matchBlock(types, /export interface SchemaApplyModeRequest\b/);
assert.match(applyModeDecl, /confirmed\??:\s*boolean/, "SchemaApplyModeRequest declares a confirmed field");
assert.match(applyModeDecl, /confirm_token\??:\s*string/, "SchemaApplyModeRequest declares a confirm_token field");

// 12. classifyFailure disambiguates schema-editor vs schema-intelligence
// error codes via two distinct Sets, falls back to validation (422) then
// not_found (404) then unknown, in that order.
const classifier = matchMethodBlock(schemaApi, /\n {2}classifyFailure\(/);
assert.match(
  classifier,
  /classifyFailure\(\s*failure: ApiFailure\s*\): SchemaEditorErrorCode \| SchemaIntelligenceErrorCode \| "validation" \| "not_found" \| "unknown"/,
  "classifyFailure is typed to return the union of both error-code enums plus the three fallback literals"
);
const status422Index = classifier.search(/failure\.meta\.status === 422/);
const status404Index = classifier.search(/failure\.meta\.status === 404/);
assert.ok(status422Index !== -1 && status404Index !== -1, "classifyFailure has both status-code fallback branches");
assert.ok(status422Index < status404Index, "classifyFailure checks 422 before falling back to 404");
assert.match(classifier, /return "validation";/, "classifyFailure returns \"validation\" for 422");
assert.match(classifier, /return "not_found";/, "classifyFailure returns \"not_found\" for 404");
assert.match(classifier, /return "unknown";/, "classifyFailure ends with an explicit unknown fallback");
assert.match(schemaApi, /const SCHEMA_EDITOR_ERROR_CODES = new Set<SchemaEditorErrorCode>/, "SCHEMA_EDITOR_ERROR_CODES is declared as a typed Set");
assert.match(schemaApi, /const SCHEMA_INTELLIGENCE_ERROR_CODES = new Set<SchemaIntelligenceErrorCode>/, "SCHEMA_INTELLIGENCE_ERROR_CODES is declared as a typed Set");

// 13. Every string literal in SCHEMA_EDITOR_ERROR_CODES / SCHEMA_INTELLIGENCE_
// ERROR_CODES is actually declared on its corresponding type -- catches a
// code being added to the runtime Set without a matching type declaration
// (or vice versa).
const editorCodesBlock = matchDeclaration(schemaApi, /const SCHEMA_EDITOR_ERROR_CODES = new Set<SchemaEditorErrorCode>\(\[/);
const editorCodeLiterals = [...editorCodesBlock.matchAll(/"([A-Za-z_]+)"/g)].map(([, value]) => value);
const editorTypeDecl = matchDeclaration(types, /export type SchemaEditorErrorCode =/);
const declaredEditorLiterals = [...editorTypeDecl.matchAll(/"([A-Za-z_]+)"/g)].map(([, value]) => value);
for (const literal of editorCodeLiterals) {
  assert.ok(declaredEditorLiterals.includes(literal), `SCHEMA_EDITOR_ERROR_CODES's "${literal}" is declared on SchemaEditorErrorCode`);
}
assert.deepEqual([...editorCodeLiterals].sort(), [...declaredEditorLiterals].sort(), "SCHEMA_EDITOR_ERROR_CODES exactly matches every literal declared on SchemaEditorErrorCode");

const intelCodesBlock = matchDeclaration(schemaApi, /const SCHEMA_INTELLIGENCE_ERROR_CODES = new Set<SchemaIntelligenceErrorCode>\(\[/);
const intelCodeLiterals = [...intelCodesBlock.matchAll(/"([A-Za-z_]+)"/g)].map(([, value]) => value);
const intelTypeDecl = matchDeclaration(types, /export type SchemaIntelligenceErrorCode =/);
const declaredIntelLiterals = [...intelTypeDecl.matchAll(/"([A-Za-z_]+)"/g)].map(([, value]) => value);
for (const literal of intelCodeLiterals) {
  assert.ok(declaredIntelLiterals.includes(literal), `SCHEMA_INTELLIGENCE_ERROR_CODES's "${literal}" is declared on SchemaIntelligenceErrorCode`);
}
assert.deepEqual([...intelCodeLiterals].sort(), [...declaredIntelLiterals].sort(), "SCHEMA_INTELLIGENCE_ERROR_CODES exactly matches every literal declared on SchemaIntelligenceErrorCode");

// 14. SchemaApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ SchemaApi \} from "\.\/engine\/schema";/, "index.ts imports SchemaApi");
assert.match(index, /schema: SchemaApi;/, "index.ts declares schema: SchemaApi on the engine surface");
assert.match(index, /schema: new SchemaApi\(client\)/, "index.ts instantiates SchemaApi with the shared client");
assert.match(index, /\n\s+SchemaApi,/, "index.ts re-exports SchemaApi");

// 15. Every Schema-prefixed type referenced from schema.ts's import block is
// actually declared in types.ts -- catches typos and dead imports drifting
// in either direction.
const importBlock = matchBlock(schemaApi, /^import type \{\n {2}ApiFailure,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}([A-Za-z][A-Za-z0-9]*),?$/gm)].map(([, name]) => name);
assert.ok(importedTypeNames.length >= 40, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by schema.ts is declared in types.ts`);
}

// 16. alterSequence forwards schema_name (and any other list-style query
// scoping) via the query string, not the JSON body -- the sequence ALTER
// route's schema_name is a query parameter, not a body field, unlike almost
// every other mutation route in this domain.
const alterSequenceBody = matchMethodBlock(schemaApi, /\n {2}alterSequence\(/);
assert.match(alterSequenceBody, /params:\s*SchemaListParams/, "alterSequence accepts a separate params argument for query-string fields");
assert.match(alterSequenceBody, /query\(params\)/, "alterSequence appends its params via the query() helper (not the JSON body)");
const alterSequenceRequestDecl = matchBlock(types, /export interface SchemaAlterSequenceRequest\b/);
assert.doesNotMatch(alterSequenceRequestDecl, /schema_name/, "SchemaAlterSequenceRequest does not declare schema_name (it travels via the query string, not the body)");
assert.match(alterSequenceRequestDecl, /restart\??:\s*number \| null/, "SchemaAlterSequenceRequest declares restart (not restart_with)");
assert.match(alterSequenceRequestDecl, /min_value\??:\s*number \| null/, "SchemaAlterSequenceRequest declares min_value (not minvalue)");
assert.match(alterSequenceRequestDecl, /max_value\??:\s*number \| null/, "SchemaAlterSequenceRequest declares max_value (not maxvalue)");

// 17. Package.json wires up a script for every route plus the domain script,
// and the aggregate test:schema script runs all of them.
function kebab(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}
// Covered by behaviour tests in src/lib/api/route-paths.test.ts (verb, path, query and body through a
// fake fetch) instead of a source-matching script of their own.
const routeTestMethods = ["schemas"];
for (const name of routeMethods.filter((n) => !routeTestMethods.includes(n))) {
  const slug = `schema-${kebab(name)}`;
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:schema"].includes(`npm run test:${slug}`),
    `test:schema runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:schema-domain"], "package.json registers test:schema-domain");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-domain"),
  "test:schema runs test:schema-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:schema"), "top-level test script runs test:schema");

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
