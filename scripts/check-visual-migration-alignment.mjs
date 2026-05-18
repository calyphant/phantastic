import { readFileSync } from "node:fs";

const files = {
  packageJson: "package.json",
  contract: "src/visual-migration-api-contract.md",
  integrationConflictPlan: "src/visual-migration-integration-conflict-plan.md",
  matrix: "src/visual-migration-route-coverage.md",
  schemaChange: "src/lib/api/schema-change.ts",
  lifecycle: "src/lib/utils/schema-lifecycle.ts",
  types: "src/lib/api/types.ts",
  schemaPanel: "src/lib/components/SchemaChangeStatePanel.svelte",
  pendingBanners: "src/lib/components/PendingChangeBanners.svelte",
  tablesApi: "src/lib/api/engine/tables.ts",
  schemaApi: "src/lib/api/engine/schema.ts",
  migrationsApi: "src/lib/api/engine/migrations.ts",
  extensionsApi: "src/lib/api/engine/extension.ts",
  aiApi: "src/lib/api/ai/ai.ts",
  dataTab: "src/lib/components/DataTab.svelte",
  schemaTab: "src/lib/components/SchemaTab.svelte",
  schemaPage: "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/+page.svelte",
  aiPage: "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/ai/+page.svelte",
  migrationsPage:
    "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte",
  migrationDetail:
    "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte",
  extensionsPage:
    "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/extensions/+page.svelte",
  schemaDiffPage:
    "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/diff/+page.svelte",
  backupDiffPage:
    "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/[backupId]/diff/+page.svelte",
  backupDetailPage:
    "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/[backupId]/+page.svelte",
  enumPage:
    "src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/enums/+page.svelte",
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

function assertNotContains(name, text, snippet) {
  if (text.includes(snippet)) {
    throw new Error(`${name} contains forbidden drift snippet:\n${snippet}`);
  }
}

function assertMatch(name, text, pattern) {
  if (!pattern.test(text)) {
    throw new Error(`${name} does not match ${pattern}`);
  }
}

function assertAllContains(name, text, snippets) {
  for (const snippet of snippets) assertContains(name, text, snippet);
}

function assertAnyContains(name, text, snippets) {
  if (!snippets.some((snippet) => text.includes(snippet))) {
    throw new Error(
      `${name} is missing one of required snippets:\n${snippets.join("\n--- or ---\n")}`
    );
  }
}

function extractConstArrayItems(name, text, constName) {
  const pattern = new RegExp(`const ${constName} = new Set<[^>]+>\\(\\[([\\s\\S]*?)\\]\\);`);
  const match = text.match(pattern);
  if (!match) throw new Error(`${name} is missing ${constName}`);
  return [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
}

function extractFunctionBody(name, text, functionName) {
  const signature = `function ${functionName}`;
  const start = text.indexOf(signature);
  if (start === -1) throw new Error(`${name} is missing ${functionName}`);
  const bodyStart = text.indexOf("{", start);
  if (bodyStart === -1) throw new Error(`${name} is missing ${functionName} body`);

  let depth = 0;
  for (let index = bodyStart; index < text.length; index += 1) {
    if (text[index] === "{") depth += 1;
    if (text[index] === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(bodyStart + 1, index);
    }
  }

  throw new Error(`${name} has an unterminated ${functionName} body`);
}

function assertSameItems(name, actual, expected) {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson !== expectedJson) {
    throw new Error(`${name} mismatch:\nactual: ${actualJson}\nexpected: ${expectedJson}`);
  }
}

const canonicalStatuses = [
  "applied",
  "pending",
  "queued",
  "blocked",
  "dependency-missing",
  "needs-review",
  "failed",
  "applying",
  "refresh-needed",
];

for (const status of canonicalStatuses) {
  assertContains("SchemaChangeStatus union", source.types, `| "${status}"`);
  assertContains("schemaChangeStatuses set", source.schemaChange, `"${status}"`);
}

assertSameItems(
  "schemaChangeStatuses canonical order",
  extractConstArrayItems("schema-change helper", source.schemaChange, "schemaChangeStatuses"),
  canonicalStatuses
);

const neverAppliedStatuses = [
  "pending",
  "queued",
  "blocked",
  "dependency-missing",
  "needs-review",
  "failed",
  "applying",
  "refresh-needed",
];

assertSameItems(
  "notAppliedStatuses canonical order",
  extractConstArrayItems("schema-change helper", source.schemaChange, "notAppliedStatuses"),
  neverAppliedStatuses
);

for (const notApplied of neverAppliedStatuses) {
  assertContains("contract status table", source.contract, `| \`${notApplied}\``);
}

const isAppliedSchemaChangeBody = extractFunctionBody(
  "schema-change helper",
  source.schemaChange,
  "isAppliedSchemaChange"
);
const notAppliedGuardIndex = isAppliedSchemaChangeBody.indexOf(
  "if (mustNotTreatAsAppliedSchemaChange(response)) return false;"
);
const appliedTrueIndex = isAppliedSchemaChangeBody.indexOf("response.applied === true");
if (
  notAppliedGuardIndex === -1 ||
  appliedTrueIndex === -1 ||
  notAppliedGuardIndex > appliedTrueIndex
) {
  throw new Error(
    "isAppliedSchemaChange must reject every notAppliedStatuses value before accepting applied=true"
  );
}

assertAllContains("canonical normalization feeds disposition", source.schemaChange, [
  "status: asStatus(record.status)",
  "disposition: schemaChangeDisposition(canonical)",
]);

assertAllContains("schema-change status alias boundary", source.schemaChange, [
  "const schemaChangeStatusAliases",
  'dependency_missing: "dependency-missing"',
  'needs_review: "needs-review"',
  'refresh_needed: "refresh-needed"',
  "const aliased = schemaChangeStatusAliases[value]",
]);
const asStatusBody = extractFunctionBody("schema-change helper", source.schemaChange, "asStatus");
const aliasLookupIndex = asStatusBody.indexOf("const aliased = schemaChangeStatusAliases[value]");
const canonicalLookupIndex = asStatusBody.indexOf("schemaChangeStatuses.has");
if (
  aliasLookupIndex === -1 ||
  canonicalLookupIndex === -1 ||
  aliasLookupIndex > canonicalLookupIndex
) {
  throw new Error(
    "asStatus must normalize temporary snake_case aliases before checking canonical statuses"
  );
}
assertAllContains("schema-change status guards", source.schemaChange, [
  "const status = asStatus(response.status);",
  "status != null && notAppliedStatuses.has(status)",
  "if (mustNotTreatAsAppliedSchemaChange(response)) return false;",
  'return status === "applied" || response.applied === true;',
]);
const schemaChangeStatusType = source.types.slice(
  source.types.indexOf("export type SchemaChangeStatus ="),
  source.types.indexOf("export type SchemaChangeRiskLevel =")
);
assertNotContains(
  "SchemaChangeStatus snake_case drift",
  schemaChangeStatusType,
  '| "needs_review"'
);
assertNotContains(
  "SchemaChangeStatus snake_case drift",
  schemaChangeStatusType,
  '| "refresh_needed"'
);
assertNotContains(
  "SchemaChangeStatus snake_case drift",
  schemaChangeStatusType,
  '| "dependency_missing"'
);
assertContains(
  "integration conflict plan canonical status vocabulary",
  source.integrationConflictPlan,
  '"status": "applied | pending | queued | blocked | dependency-missing | needs-review | failed | applying | refresh-needed"'
);
assertAllContains("visual migration docs canonical vocabulary guidance", source.contract, [
  "schema-change response statuses use hyphenated backend wire values",
  "Temporary snake_case aliases are accepted only by the frontend API normalizer",
]);
assertAllContains(
  "integration plan canonical vocabulary guidance",
  source.integrationConflictPlan,
  [
    "Status values in this response use the canonical hyphenated wire vocabulary",
    "rollout-era snake_case spellings such as `needs_review` are temporary aliases",
  ]
);

assertAllContains("confirmation challenge", source.schemaChange, [
  "CONFIRMATION_CHALLENGE",
  "extractConfirmationToken",
  "isConfirmationRequiredSchemaChange",
]);
assertAllContains("review-required detection", source.schemaChange, [
  'status === "needs-review"',
  'response.apply_mode === "review_required"',
  "extractNextActions(response).some",
]);
assertAllContains("idempotent replay handling", source.schemaChange, [
  "isIdempotentReplaySchemaChange",
  'response?.code === "IDEMPOTENT_REPLAY"',
  "is_idempotent_replay",
]);

assertAllContains("lifecycle refresh gating", source.lifecycle, [
  "shouldRefreshSchemaFromLifecycle",
  'detail.event === "schema_changed"',
  'detail.event === "table_schema_epoch_changed"',
  'detail.event === "migration_applied"',
  "shouldPollApplyStatusFromLifecycle",
  "lifecycleMatchesConnection",
]);
assertAllContains("apply lease states", source.lifecycle, [
  '"queued"',
  '"applying"',
  '"background"',
  "isApplyLeaseActive",
]);

assertAllContains("route coverage matrix", source.matrix, [
  "| Domain",
  "Contract routes / events",
  "Product surface",
  "Backend SQL",
  "Verification anchors",
  "Migrations",
  "Table import",
  "AI acceptance",
  "Schema diff acceptance",
  "Extensions",
  "Backups / restore",
  "Lifecycle / realtime",
]);

assertNotContains("contract naming drift", source.contract, "schema_change_apply_mode");
assertNotContains("import page naming drift", source.importPage, "schema_change_apply_mode");
assertContains("import init canonical apply mode", source.importPage, 'apply_mode: "pending"');

const surfaceRequirements = [
  {
    name: "AI acceptance",
    text: source.aiPage,
    snippets: [
      "acceptSqlMigration",
      'apply_mode: "review_required"',
      "acceptedMigration",
      "SchemaChangeStatePanel",
      "PendingChangeBanners",
      "ensureApplyLeaseAvailable",
      "connectionApplyLeaseActive",
      "createSchemaChangeController",
    ],
  },
  {
    name: "schema diff acceptance",
    text: source.schemaDiffPage,
    snippets: [
      "api.engine.schema.diffMigration",
      'apply_mode: "pending"',
      "reviewedSql",
      "extractConfirmationToken",
      "SchemaChangeStatePanel",
      "PendingChangeBanners",
      "ensureApplyLeaseAvailable",
      "schemaEpochFieldsFromResponse",
    ],
  },
  {
    name: "backup diff acceptance",
    text: source.backupDiffPage,
    snippets: [
      "api.engine.schema.diffMigration",
      'apply_mode: "pending"',
      "reviewedSql",
      "extractConfirmationToken",
      "SchemaChangeStatePanel",
      "PendingChangeBanners",
      "ensureApplyLeaseAvailable",
    ],
  },
  {
    name: "manual migration validation",
    text: source.migrationsPage,
    snippets: [
      "preflightCreateSql",
      "api.engine.migrations.validate",
      "api.engine.migrations.createManual",
      "has_conflict",
      "conflictReport",
      "PendingChangeBanners",
      "ensureApplyLeaseAvailable",
    ],
  },
  {
    name: "extension dependency flow",
    text: source.extensionsPage,
    snippets: [
      "stateDependencyMissing",
      "stateMissingDependencies",
      "extractConfirmationToken",
      "SchemaChangeStatePanel",
      "PendingChangeBanners",
      "ensureApplyLeaseAvailable",
      'apply_mode: "now"',
    ],
  },
  {
    name: "backup restore flow",
    text: source.backupDetailPage,
    snippets: [
      "restoreContract",
      "SchemaChangeStatePanel",
      "PendingChangeBanners",
      "ensureApplyLeaseAvailable",
      "connectionApplyLeaseActive",
      "migration_id",
    ],
  },
  {
    name: "enum schema operations",
    text: source.enumPage,
    snippets: [
      "createSchemaChangeController",
      "extractConfirmationToken",
      "SchemaChangeStatePanel",
      "PendingChangeBanners",
      "schemaEpochFieldsFromResponse",
      "ensureApplyLeaseAvailable",
      'apply_mode: "now"',
    ],
  },
  {
    name: "table import readiness",
    text: source.importPage,
    snippets: [
      'response?.status === "ready_for_chunks"',
      'phase = "schema_required"',
      "Import chunks are blocked until the readiness contract is ready_for_chunks.",
      "SchemaChangeStatePanel",
      "PendingChangeBanners",
      "schemaEpochFieldsFromResponse",
      "ensureApplyLeaseAvailable",
      'apply_mode: "pending"',
    ],
  },
  {
    name: "schema/table views",
    text: `${source.schemaPage}\n${source.schemaTab}\n${source.dataTab}`,
    snippets: [
      "PendingChangeBanners",
      "SchemaChangeStatePanel",
      "schemaEpochFieldsFromResponse",
      "staleSchemaResponseFromFailure",
      "shouldRefreshSchemaFromLifecycle",
      "lifecycleMatchesConnection",
    ],
  },
];

for (const surface of surfaceRequirements) {
  assertAllContains(surface.name, surface.text, surface.snippets);
}

const schemaChangingSurfaces = [
  ["AI", source.aiPage],
  ["Migrations", source.migrationsPage],
  ["Migration detail", source.migrationDetail],
  ["Extensions", source.extensionsPage],
  ["Schema diff", source.schemaDiffPage],
  ["Backup diff", source.backupDiffPage],
  ["Backup restore", source.backupDetailPage],
  ["Enums", source.enumPage],
  ["Import", source.importPage],
];

for (const [name, text] of schemaChangingSurfaces) {
  assertContains(`${name} apply-status polling`, text, "refreshApplyStatus");
  assertContains(`${name} pending-change banner`, text, "PendingChangeBanners");
  assertAnyContains(`${name} active-lease control disabling`, text, [
    "connectionApplyLeaseActive",
    "applyControlsDisabled",
  ]);
}

assertAllContains("migration API validation and locks", source.migrationsApi, [
  "applyStatus(connectionId",
  "validate(",
  "createManual(",
  "classifyFailure",
]);
assertContains("AI API acceptance helper", source.aiApi, "acceptSqlMigration");
assertContains("extension dependency classifier", source.extensionsApi, "dependency_missing");
assertContains("schema operation validation", source.schemaApi, "validateSchemaOperationMode");
assertContains(
  "table import compatibility fields",
  source.tablesApi,
  "SchemaChangeCompatibilityFields"
);

assertAllContains("risk/conflict/predecessor rendering", source.schemaPanel, [
  "pending_predecessor_count",
  "risk_reasons",
  "conflicts",
  "conflict_options",
  "extensions_required",
]);
assertAllContains("pending predecessor banner", source.pendingBanners, [
  "predecessorId",
  "conflictCodes",
  "risk_level",
  "conflict_options",
]);

assertAllContains(
  "stale epoch handling",
  `${source.dataTab}\n${source.schemaTab}\n${source.importPage}\n${source.types}`,
  ["staleSchemaResponseFromFailure", "schemaEpochFieldsFromResponse", "base_schema_epoch"]
);

assertAllContains(
  "lifecycle subscriptions",
  `${source.aiPage}\n${source.extensionsPage}\n${source.schemaDiffPage}\n${source.backupDiffPage}\n${source.backupDetailPage}\n${source.enumPage}\n${source.importPage}`,
  [
    "addSchemaLifecycleListeners(handleLifecycleEvent)",
    "removeSchemaLifecycleListeners(handleLifecycleEvent)",
  ]
);

console.log("visual migration alignment checks passed");
