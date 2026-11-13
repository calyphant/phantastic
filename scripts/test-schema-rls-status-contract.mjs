import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const types = readFileSync("src/lib/api/types.ts", "utf8");
const aiExplainPanel = readFileSync("src/lib/components/ai/AiExplainPanel.svelte", "utf8");
const policiesPage = readFileSync(
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/policies/+page.svelte",
  "utf8"
);
const overviewPage = readFileSync(
  "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/overview/+page.svelte",
  "utf8"
);
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Regression contract for the rls field shape across SchemaTableDetail and
// SchemaPoliciesResponse. The backend has always returned rls as an object
// ({"enabled": boolean, "forced": boolean}, reflecting pg_class.relhasrls +
// relforcerowsecurity), but the types and docs previously modeled it as a
// plain boolean. That mismatch meant `details.rls` was truthy for *any*
// object (including {enabled: false, ...}), so the overview page's "RLS
// status" stat card always rendered "Enabled", and force-RLS status was
// treated as permanently unknowable even though the backend was returning it
// all along. This contract pins the corrected object shape and the call
// sites that must read .enabled/.forced rather than treating rls as a boolean.

const rlsStatusDecl = matchBlock(types, /export interface SchemaRlsStatus\b/);
assert.match(rlsStatusDecl, /enabled:\s*boolean;/, "SchemaRlsStatus declares enabled");
assert.match(rlsStatusDecl, /forced:\s*boolean;/, "SchemaRlsStatus declares forced");

const tableDetailDecl = matchBlock(types, /export interface SchemaTableDetail\b/);
assert.match(tableDetailDecl, /rls:\s*SchemaRlsStatus;/, "SchemaTableDetail.rls is typed as SchemaRlsStatus, not boolean");

const policiesResponseDecl = matchBlock(types, /export interface SchemaPoliciesResponse\b/);
assert.match(policiesResponseDecl, /rls:\s*SchemaRlsStatus;/, "SchemaPoliciesResponse.rls is typed as SchemaRlsStatus, not boolean");

// Guard the regression directly: neither response interface may declare rls
// as a bare boolean again.
assert.doesNotMatch(tableDetailDecl, /rls:\s*boolean;/, "SchemaTableDetail.rls must not regress to a plain boolean");
assert.doesNotMatch(policiesResponseDecl, /rls:\s*boolean;/, "SchemaPoliciesResponse.rls must not regress to a plain boolean");

// AiExplainPanel: availability check and SQL-context builder must read
// rls.enabled (an object property access), not treat rls itself as the
// boolean -- and must be able to emit FORCE ROW LEVEL SECURITY when
// rls.forced is true, since that information is real now.
assert.match(aiExplainPanel, /tableDetails\?\.rls\?\.enabled\s*!==\s*undefined/, "AiExplainPanel's RLS segment availability check reads rls?.enabled, not rls itself");
assert.match(aiExplainPanel, /selected\.has\("security"\)\s*&&\s*tableDetails\.rls\?\.enabled/, "AiExplainPanel's SQL-context builder gates the RLS section on rls.enabled, not truthy rls");
assert.match(aiExplainPanel, /tableDetails\.rls\.forced/, "AiExplainPanel reads rls.forced to decide whether to emit FORCE ROW LEVEL SECURITY");
assert.doesNotMatch(aiExplainPanel, /never returned by any endpoint/i, "AiExplainPanel's stale 'force-RLS is never returned' comment must be removed now that it is returned");

// Policies page: rlsEnabled/rlsForced must be derived from .enabled/.forced,
// and the page must no longer render a hardcoded 'FORCE unknown' placeholder
// now that the backend actually returns forced status.
assert.match(policiesPage, /rlsEnabled\s*=\s*\$derived\(policiesData\?\.rls\.enabled\s*\?\?\s*details\?\.rls\?\.enabled\s*\?\?\s*false\)/, "policies page derives rlsEnabled from rls.enabled");
assert.match(policiesPage, /rlsForced\s*=\s*\$derived\(policiesData\?\.rls\.forced\s*\?\?\s*details\?\.rls\?\.forced\s*\?\?\s*false\)/, "policies page derives a real rlsForced value from rls.forced");
assert.doesNotMatch(policiesPage, /FORCE unknown/, "policies page no longer renders the 'FORCE unknown' placeholder badge");
assert.doesNotMatch(policiesPage, /not returned by the backend/i, "policies page no longer claims force-RLS status is unavailable");

// Overview page: the RLS stat card must branch on rls.enabled, not on the
// rls object's truthiness (which was always true for any object).
assert.match(overviewPage, /details\.rls\.enabled/, "overview page's RLS stat card reads rls.enabled");
assert.doesNotMatch(overviewPage, /class:stat-card--rls-on=\{details\.rls\}/, "overview page must not gate the RLS stat card on rls's object truthiness");

assert.ok(packageJson.scripts["test:schema-rls-status"], "package.json registers test:schema-rls-status");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-rls-status"),
  "test:schema runs test:schema-rls-status"
);

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  return readBalancedBlock(source, start, open);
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
