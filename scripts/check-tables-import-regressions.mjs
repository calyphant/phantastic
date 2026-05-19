import { readFileSync } from "node:fs";

const files = {
  tablesApi: "src/lib/api/engine/tables.ts",
  dataTab: "src/lib/components/DataTab.svelte",
  importPage:
    "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/import/+page.svelte",
};

const source = Object.fromEntries(
  Object.entries(files).map(([key, path]) => [key, readFileSync(path, "utf8")])
);

function assertContains(name, text, snippet) {
  if (!text.includes(snippet)) {
    throw new Error(`${name} is missing required snippet:\n${snippet}`);
  }
}

function assertMatch(name, text, pattern) {
  if (!pattern.test(text)) {
    throw new Error(`${name} does not match ${pattern}`);
  }
}

// Row-write epoch protection must be preserved for every mutating row surface.
assertContains("insertRow body", source.tablesApi, "const body: TableInsertRowRequest = { data, ...epochFields };");
assertMatch(
  "updateRow body type",
  source.tablesApi,
  /data:\s*Record<string, unknown>;[\s\S]*row_version\?:[\s\S]*}\s*&\s*RowWriteEpochFields/
);
assertMatch(
  "bulkUpdate body type",
  source.tablesApi,
  /bulkUpdate\([\s\S]*rows:\s*Record<string, unknown>\[];[\s\S]*}\s*&\s*RowWriteEpochFields/
);
assertMatch(
  "importChunk body type",
  source.tablesApi,
  /importChunk\([\s\S]*rows:\s*Record<string, unknown>\[];[\s\S]*}\s*&\s*RowWriteEpochFields/
);
assertContains("inline update epochs", source.dataTab, "...currentEpochFields(),");
assertContains("insert epochs", source.dataTab, "currentEpochFields()");

// Stale schema diagnostics must be routed through the canonical stale handler on row-write failures.
assertContains("stale banner state panel", source.dataTab, "<SchemaChangeStatePanel");
assertContains(
  "stale write failure handler",
  source.dataTab,
  "staleSchemaResponseFromFailure(result)"
);
assertContains("delete stale handler", source.dataTab, 'handleWriteFailure(r1, "Delete failed"');
assertContains(
  "bulk delete stale handler",
  source.dataTab,
  'handleWriteFailure(r, "Bulk delete failed"'
);

// Import chunks must be gated by readiness and must carry the readiness epoch fields.
assertContains(
  "readiness guard helper call",
  source.importPage,
  "canSendImportChunks(initResult.data)"
);
assertContains(
  "chunk blocked until ready_for_chunks",
  source.importPage,
  "Import chunks are blocked until the readiness contract is ready_for_chunks."
);
assertContains(
  "chunk guard helper call",
  source.importPage,
  "!canSendImportChunks(importSchemaState) || !importSessionId"
);
assertContains("chunk epoch fields", source.importPage, "...importReadinessEpochFields(),");
assertContains("schema_changes_required phase", source.importPage, 'phase = "schema_required";');
assertContains(
  "tables api readiness controller",
  source.tablesApi,
  "canSendImportChunks(initResponse"
);

// Required import schema offers must always provide a route to migration review/apply.
assertContains(
  "required offer review href helper",
  source.importPage,
  "function requiredOfferReviewHref"
);
assertContains(
  "required offer review link",
  source.importPage,
  "href={requiredOfferReviewHref(offer)}"
);
assertContains("migration fallback route", source.importPage, "connections/${connId}/migrations`");

console.log("tables/import regression checks passed");
