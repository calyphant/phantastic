import { readFileSync } from "node:fs";

const files = {
  packageJson: "package.json",
  contract: "src/visual-migration-api-contract.md",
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

for (const notApplied of canonicalStatuses.filter((status) => status !== "applied")) {
  assertMatch(
    `not-applied status ${notApplied}`,
    source.schemaChange,
    new RegExp(`const notAppliedStatuses[\\s\\S]*"${notApplied}"`)
  );
}

assertAllContains("confirmation challenge", source.schemaChange, [
  "CONFIRMATION_CHALLENGE",
  "extractConfirmationToken",
  "isConfirmationRequiredSchemaChange",
]);
assertAllContains("review-required detection", source.schemaChange, [
  'response.status === "needs-review"',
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
